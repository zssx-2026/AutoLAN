/*
 * Infinity AutoLAN - Winsock per-process binding hook DLL
 *
 * Injected into a target process (and propagated into its children).
 * All new TCP/UDP sockets are bound to the adapter selected by AutoLAN:
 *   - connect / WSAConnect / ConnectEx / sendto / WSASendTo use the bound address
 *   - sockets explicitly bound by the app get IP_UNICAST_IF set
 *   - CreateProcessW/A injects this DLL into children so grandchildren are covered too
 *
 * Configuration source (first match wins):
 *   1) Environment: AUTOLAN_BIND_IP, AUTOLAN_BIND_IFINDEX, AUTOLAN_BIND_IPV6
 *   2) %ProgramData%\Infinity\AutoLAN\bindings\<pid>.cfg  (ip= / ifindex= / ipv6=)
 */
#define WIN32_LEAN_AND_MEAN
#define _CRT_SECURE_NO_WARNINGS
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <tlhelp32.h>
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#ifndef IP_UNICAST_IF
#define IP_UNICAST_IF 31
#endif
#ifndef IPV6_UNICAST_IF
#define IPV6_UNICAST_IF 31
#endif
#ifndef CREATE_UNICODE_ENVIRONMENT
#define CREATE_UNICODE_ENVIRONMENT 0x00000400
#endif

#define AUTOLAN_MAX 512

/* ------------------------------------------------------------------ */
/* configuration state                                                 */
/* ------------------------------------------------------------------ */
static HMODULE g_self = NULL;
static WCHAR g_dll_dir[MAX_PATH] = {0};
static WCHAR g_dll_path[MAX_PATH] = {0};
static volatile LONG g_ready = 0;

static BOOL g_bind4 = FALSE;
static struct in_addr g_ip4;
static DWORD g_if4 = 0;
static BOOL g_bind6 = FALSE;
static struct in6_addr g_ip6;

static char g_cfg_ip[64] = {0};
static char g_cfg_ip6[128] = {0};
static DWORD g_cfg_if = 0;

/* ------------------------------------------------------------------ */
/* original function pointers                                          */
/* ------------------------------------------------------------------ */
typedef int (WSAAPI *connect_t)(SOCKET, const struct sockaddr *, int);
typedef int (WSAAPI *WSAConnect_t)(SOCKET, const struct sockaddr *, int, LPWSABUF, LPWSABUF, LPQOS, LPQOS);
typedef BOOL (PASCAL *ConnectEx_t)(SOCKET, const struct sockaddr *, int, PVOID, DWORD, LPDWORD, LPOVERLAPPED);
typedef int (WSAAPI *sendto_t)(SOCKET, const char *, int, int, const struct sockaddr *, int);
typedef int (WSAAPI *WSASendTo_t)(SOCKET, LPWSABUF, DWORD, LPDWORD, DWORD, const struct sockaddr *, int, LPWSAOVERLAPPED, LPWSAOVERLAPPED_COMPLETION_ROUTINE);
typedef int (WSAAPI *bind_t)(SOCKET, const struct sockaddr *, int);
typedef FARPROC (WINAPI *GetProcAddress_t)(HMODULE, LPCSTR);
typedef BOOL (WINAPI *CreateProcessW_t)(LPCWSTR, LPWSTR, LPSECURITY_ATTRIBUTES, LPSECURITY_ATTRIBUTES, BOOL, DWORD, LPVOID, LPCWSTR, LPSTARTUPINFOW, LPPROCESS_INFORMATION);
typedef BOOL (WINAPI *CreateProcessA_t)(LPCSTR, LPSTR, LPSECURITY_ATTRIBUTES, LPSECURITY_ATTRIBUTES, BOOL, DWORD, LPVOID, LPCSTR, LPSTARTUPINFOA, LPPROCESS_INFORMATION);

static connect_t real_connect = NULL;
static WSAConnect_t real_WSAConnect = NULL;
static ConnectEx_t real_ConnectEx = NULL;
static sendto_t real_sendto = NULL;
static WSASendTo_t real_WSASendTo = NULL;
static bind_t real_bind = NULL;
static GetProcAddress_t real_GetProcAddress = NULL;
static CreateProcessW_t real_CreateProcessW = NULL;
static CreateProcessA_t real_CreateProcessA = NULL;

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */
static void cfg_dir_path(WCHAR *out, DWORD cch) {
    WCHAR base[MAX_PATH];
    DWORD n = GetEnvironmentVariableW(L"AUTOLAN_CFG_DIR", base, MAX_PATH);
    if (n > 0 && n < MAX_PATH) {
        _snwprintf(out, cch - 1, L"%s", base);
    } else {
        DWORD m = GetEnvironmentVariableW(L"ProgramData", base, MAX_PATH);
        if (m == 0 || m >= MAX_PATH) wcscpy(base, L"C:\\ProgramData");
        _snwprintf(out, cch - 1, L"%s\\Infinity\\AutoLAN\\bindings", base);
    }
    out[cch - 1] = 0;
}

static BOOL is_v4_mapped(const struct in6_addr *a) {
    static const unsigned char pfx[12] = {0,0,0,0,0,0,0,0,0,0,0xff,0xff};
    return memcmp(a->s6_addr, pfx, 12) == 0;
}

static BOOL is_v6_loopback(const struct in6_addr *a) {
    static const unsigned char lb[16] = {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1};
    return memcmp(a->s6_addr, lb, 16) == 0;
}

static BOOL dest_bypass(const struct sockaddr *name, int namelen) {
    if (!name || namelen < (int)sizeof(struct sockaddr)) return TRUE;
    if (name->sa_family == AF_INET && namelen >= (int)sizeof(struct sockaddr_in)) {
        const struct sockaddr_in *s = (const struct sockaddr_in *)name;
        DWORD a = ntohl(s->sin_addr.s_addr);
        if ((a >> 24) == 127) return TRUE;          /* loopback */
        if (a == 0) return TRUE;                     /* 0.0.0.0 */
        if (a >= 0xE0000000u) return TRUE;           /* multicast / broadcast */
        return FALSE;
    }
    if (name->sa_family == AF_INET6 && namelen >= (int)sizeof(struct sockaddr_in6)) {
        const struct sockaddr_in6 *s6 = (const struct sockaddr_in6 *)name;
        if (is_v6_loopback(&s6->sin6_addr)) return TRUE;
        if (s6->sin6_addr.s6_addr[0] == 0xff) return TRUE;                    /* multicast */
        if (s6->sin6_addr.s6_addr[0] == 0xfe && (s6->sin6_addr.s6_addr[1] & 0xc0) == 0x80) return TRUE; /* link-local */
        return FALSE;
    }
    return TRUE;
}

static void force_interface(SOCKET s, int family) {
    if (family == AF_INET && g_if4) {
        DWORD idx = htonl(g_if4);
        setsockopt(s, IPPROTO_IP, IP_UNICAST_IF, (const char *)&idx, sizeof(idx));
    } else if (family == AF_INET6 && g_if4) {
        DWORD idx = htonl(g_if4);
        setsockopt(s, IPPROTO_IPV6, IPV6_UNICAST_IF, (const char *)&idx, sizeof(idx));
    }
}

/* Get current local bind state of a socket.
 * returns: 0 unbound, 1 bound specific address, 2 bound wildcard with port, 3 other/unknown */
static int sock_bind_state(SOCKET s, int *out_family, struct in_addr *out_v4, struct in6_addr *out_v6, USHORT *out_port) {
    struct sockaddr_storage ss;
    int slen = sizeof(ss);
    memset(&ss, 0, sizeof(ss));
    *out_family = AF_UNSPEC;
    if (out_port) *out_port = 0;
    if (getsockname(s, (struct sockaddr *)&ss, &slen) != 0) return 0;
    if (ss.ss_family == AF_INET) {
        struct sockaddr_in *in = (struct sockaddr_in *)&ss;
        *out_family = AF_INET;
        if (out_v4) *out_v4 = in->sin_addr;
        if (out_port) *out_port = ntohs(in->sin_port);
        if (in->sin_addr.s_addr != 0) return 1;
        if (in->sin_port != 0) return 2;
        return 0;
    }
    if (ss.ss_family == AF_INET6) {
        struct sockaddr_in6 *in6 = (struct sockaddr_in6 *)&ss;
        static const unsigned char zero[16] = {0};
        *out_family = AF_INET6;
        if (out_v6) *out_v6 = in6->sin6_addr;
        if (out_port) *out_port = ntohs(in6->sin6_port);
        if (memcmp(in6->sin6_addr.s6_addr, zero, 16) != 0) return 1;
        if (in6->sin6_port != 0) return 2;
        return 0;
    }
    return 3;
}

static void prepare_socket(SOCKET s, const struct sockaddr *name, int namelen) {
    if (!g_ready) return;
    if (dest_bypass(name, namelen)) return;

    int cur_family = AF_UNSPEC;
    struct in_addr cur4;
    struct in6_addr cur6;
    USHORT cur_port = 0;
    int state = sock_bind_state(s, &cur_family, &cur4, &cur6, &cur_port);

    if (name->sa_family == AF_INET) {
        if (!g_bind4) { force_interface(s, AF_INET); return; }
        if (state == 1) { force_interface(s, AF_INET); return; }   /* app bound to a specific address */
        if (state == 2) { force_interface(s, AF_INET); return; }   /* app bound to wildcard:port */
        struct sockaddr_in local;
        memset(&local, 0, sizeof(local));
        local.sin_family = AF_INET;
        local.sin_addr = g_ip4;
        local.sin_port = 0;
        if (bind(s, (struct sockaddr *)&local, sizeof(local)) == 0) force_interface(s, AF_INET);
        else force_interface(s, AF_INET);
        return;
    }

    if (name->sa_family == AF_INET6) {
        const struct sockaddr_in6 *d6 = (const struct sockaddr_in6 *)name;
        if (is_v4_mapped(&d6->sin6_addr)) {
            if (!g_bind4) return;
            if (state == 1 || state == 2) { force_interface(s, AF_INET6); return; }
            struct sockaddr_in6 local;
            memset(&local, 0, sizeof(local));
            local.sin6_family = AF_INET6;
            local.sin6_port = 0;
            local.sin6_addr.s6_addr[10] = 0xff;
            local.sin6_addr.s6_addr[11] = 0xff;
            memcpy(&local.sin6_addr.s6_addr[12], &g_ip4, 4);
            bind(s, (struct sockaddr *)&local, sizeof(local));
            force_interface(s, AF_INET6);
            return;
        }
        if (!g_bind6) { force_interface(s, AF_INET6); return; }
        if (state == 1 || state == 2) { force_interface(s, AF_INET6); return; }
        struct sockaddr_in6 local;
        memset(&local, 0, sizeof(local));
        local.sin6_family = AF_INET6;
        local.sin6_port = 0;
        local.sin6_addr = g_ip6;
        bind(s, (struct sockaddr *)&local, sizeof(local));
        force_interface(s, AF_INET6);
        return;
    }
}

/* ------------------------------------------------------------------ */
/* Winsock hooks                                                       */
/* ------------------------------------------------------------------ */
static int WSAAPI hook_connect(SOCKET s, const struct sockaddr *name, int namelen) {
    prepare_socket(s, name, namelen);
    return real_connect(s, name, namelen);
}

static int WSAAPI hook_WSAConnect(SOCKET s, const struct sockaddr *name, int namelen, LPWSABUF in, LPWSABUF out, LPQOS qos, LPQOS qos2) {
    prepare_socket(s, name, namelen);
    return real_WSAConnect(s, name, namelen, in, out, qos, qos2);
}

static BOOL PASCAL hook_ConnectEx(SOCKET s, const struct sockaddr *name, int namelen, PVOID buf, DWORD buflen, LPDWORD sent, LPOVERLAPPED ov) {
    prepare_socket(s, name, namelen);
    return real_ConnectEx(s, name, namelen, buf, buflen, sent, ov);
}

static int WSAAPI hook_sendto(SOCKET s, const char *buf, int len, int flags, const struct sockaddr *to, int tolen) {
    prepare_socket(s, to, tolen);
    return real_sendto(s, buf, len, flags, to, tolen);
}

static int WSAAPI hook_WSASendTo(SOCKET s, LPWSABUF bufs, DWORD count, LPDWORD sent, DWORD flags, const struct sockaddr *to, int tolen, LPWSAOVERLAPPED ov, LPWSAOVERLAPPED_COMPLETION_ROUTINE cr) {
    prepare_socket(s, to, tolen);
    return real_WSASendTo(s, bufs, count, sent, flags, to, tolen, ov, cr);
}

static int WSAAPI hook_bind(SOCKET s, const struct sockaddr *name, int namelen) {
    int rc = real_bind(s, name, namelen);
    if (rc == 0 && g_ready && name) {
        if (name->sa_family == AF_INET && g_bind4) force_interface(s, AF_INET);
        else if (name->sa_family == AF_INET6) force_interface(s, AF_INET6);
    }
    return rc;
}

/* ------------------------------------------------------------------ */
/* child process injection                                             */
/* ------------------------------------------------------------------ */
static BOOL is_target_wow64(HANDLE hProcess) {
    typedef BOOL (WINAPI *IsWow64Process2_t)(HANDLE, USHORT *, USHORT *);
    static IsWow64Process2_t fn = NULL;
    static BOOL tried = FALSE;
    if (!tried) {
        HMODULE k = GetModuleHandleW(L"kernel32.dll");
        fn = (IsWow64Process2_t)(void *)GetProcAddress(k, "IsWow64Process2");
        tried = TRUE;
    }
    if (fn) {
        USHORT procMachine = 0, nativeMachine = 0;
        if (fn(hProcess, &procMachine, &nativeMachine)) {
            return procMachine == IMAGE_FILE_MACHINE_I386;
        }
    }
    BOOL wow = FALSE;
    if (IsWow64Process(hProcess, &wow)) return wow && (sizeof(void *) == 8);
    return FALSE;
}

static void inject_dll_into(HANDLE hProcess, const WCHAR *dllPath) {
    if (!dllPath || !dllPath[0]) return;
    if (GetFileAttributesW(dllPath) == INVALID_FILE_ATTRIBUTES) return;
    SIZE_T bytes = (wcslen(dllPath) + 1) * sizeof(WCHAR);
    void *mem = VirtualAllocEx(hProcess, NULL, bytes, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
    if (!mem) return;
    if (!WriteProcessMemory(hProcess, mem, dllPath, bytes, NULL)) {
        VirtualFreeEx(hProcess, mem, 0, MEM_RELEASE);
        return;
    }
    HMODULE k32 = GetModuleHandleW(L"kernel32.dll");
    void *loadLib = (void *)GetProcAddress(k32, "LoadLibraryW");
    if (!loadLib) { VirtualFreeEx(hProcess, mem, 0, MEM_RELEASE); return; }
    HANDLE th = CreateRemoteThread(hProcess, NULL, 0, (LPTHREAD_START_ROUTINE)loadLib, mem, 0, NULL);
    if (th) {
        WaitForSingleObject(th, 6000);
        CloseHandle(th);
    }
    VirtualFreeEx(hProcess, mem, 0, MEM_RELEASE);
}

static void inject_into_child(HANDLE hProcess) {
    WCHAR dll[MAX_PATH];
    if (is_target_wow64(hProcess)) {
        _snwprintf(dll, MAX_PATH - 1, L"%s\\AutoLANHook32.dll", g_dll_dir);
    } else {
        _snwprintf(dll, MAX_PATH - 1, L"%s\\AutoLANHook64.dll", g_dll_dir);
    }
    dll[MAX_PATH - 1] = 0;
    inject_dll_into(hProcess, dll);
}

/* -------- environment block merging -------- */
typedef struct {
    WCHAR **items;
    size_t count;
    size_t cap;
} EnvList;

static void env_push(EnvList *l, WCHAR *s) {
    if (l->count + 1 >= l->cap) {
        size_t nc = l->cap ? l->cap * 2 : 64;
        WCHAR **ni = (WCHAR **)realloc(l->items, nc * sizeof(WCHAR *));
        if (!ni) return;
        l->items = ni;
        l->cap = nc;
    }
    l->items[l->count++] = s;
}

static int env_cmp(const void *a, const void *b) {
    return _wcsicmp(*(const WCHAR *const *)a, *(const WCHAR *const *)b);
}

static BOOL env_key_is_ours(const WCHAR *s, const WCHAR *key) {
    size_t n = wcslen(key);
    return _wcsnicmp(s, key, n) == 0 && s[n] == L'=';
}

static LPVOID build_env_block(const WCHAR *srcBlock, BOOL *created) {
    WCHAR own[3][160];
    _snwprintf(own[0], 159, L"AUTOLAN_BIND_IP=%hs", g_cfg_ip);
    _snwprintf(own[1], 159, L"AUTOLAN_BIND_IFINDEX=%lu", (unsigned long)g_cfg_if);
    _snwprintf(own[2], 159, L"AUTOLAN_BIND_IPV6=%hs", g_cfg_ip6);
    own[0][159] = own[1][159] = own[2][159] = 0;

    if (!srcBlock) {
        SetEnvironmentVariableW(L"AUTOLAN_BIND_IP", own[0] + wcslen(L"AUTOLAN_BIND_IP="));
        SetEnvironmentVariableW(L"AUTOLAN_BIND_IFINDEX", own[1] + wcslen(L"AUTOLAN_BIND_IFINDEX="));
        SetEnvironmentVariableW(L"AUTOLAN_BIND_IPV6", own[2] + wcslen(L"AUTOLAN_BIND_IPV6="));
        *created = FALSE;
        return NULL;
    }

    WCHAR *block = (WCHAR *)srcBlock;
    EnvList list;
    memset(&list, 0, sizeof(list));
    WCHAR *p = block;
    while (*p) {
        size_t len = wcslen(p);
        BOOL ours = env_key_is_ours(p, L"AUTOLAN_BIND_IP") || env_key_is_ours(p, L"AUTOLAN_BIND_IFINDEX") || env_key_is_ours(p, L"AUTOLAN_BIND_IPV6");
        if (!ours) env_push(&list, p);
        p += len + 1;
    }
    env_push(&list, own[0]);
    env_push(&list, own[1]);
    env_push(&list, own[2]);
    qsort(list.items, list.count, sizeof(WCHAR *), env_cmp);

    size_t total = 1;
    for (size_t i = 0; i < list.count; i++) total += wcslen(list.items[i]) + 1;
    WCHAR *out = (WCHAR *)malloc(total * sizeof(WCHAR));
    if (!out) { free(list.items); *created = FALSE; return NULL; }
    WCHAR *w = out;
    for (size_t i = 0; i < list.count; i++) {
        size_t len = wcslen(list.items[i]);
        memcpy(w, list.items[i], (len + 1) * sizeof(WCHAR));
        w += len + 1;
    }
    *w = 0;
    free(list.items);
    *created = TRUE;
    return out;
}

static BOOL WINAPI hook_CreateProcessW(LPCWSTR app, LPWSTR cmd, LPSECURITY_ATTRIBUTES pa, LPSECURITY_ATTRIBUTES ta, BOOL inherit, DWORD flags, LPVOID env, LPCWSTR cwd, LPSTARTUPINFOW si, LPPROCESS_INFORMATION pi) {
    BOOL createdEnv = FALSE;
    LPVOID useEnv = env;
    if (g_ready) useEnv = build_env_block((const WCHAR *)env, &createdEnv);
    BOOL wantSuspended = (flags & CREATE_SUSPENDED) != 0;
    BOOL ok = real_CreateProcessW(app, cmd, pa, ta, inherit, flags | CREATE_SUSPENDED, useEnv, cwd, si, pi);
    if (createdEnv) free(useEnv);
    if (ok && g_ready) {
        inject_into_child(pi->hProcess);
        if (!wantSuspended) ResumeThread(pi->hThread);
    }
    return ok;
}

/* ANSI variant: convert environment block handling separately */
static BOOL WINAPI hook_CreateProcessA(LPCSTR app, LPSTR cmd, LPSECURITY_ATTRIBUTES pa, LPSECURITY_ATTRIBUTES ta, BOOL inherit, DWORD flags, LPVOID env, LPCSTR cwd, LPSTARTUPINFOA si, LPPROCESS_INFORMATION pi) {
    BOOL wantSuspended = (flags & CREATE_SUSPENDED) != 0;
    char *merged = NULL;
    BOOL createdEnv = FALSE;

    if (g_ready) {
        if (env) {
            /* Environment blocks are almost always Unicode even for the A variant.
             * We run the process through the wide API instead, so convert inputs. */
            int nApp = app ? MultiByteToWideChar(CP_ACP, 0, app, -1, NULL, 0) : 0;
            int nCmd = cmd ? MultiByteToWideChar(CP_ACP, 0, cmd, -1, NULL, 0) : 0;
            int nCwd = cwd ? MultiByteToWideChar(CP_ACP, 0, cwd, -1, NULL, 0) : 0;
            WCHAR *wApp = nApp ? (WCHAR *)malloc(nApp * sizeof(WCHAR)) : NULL;
            WCHAR *wCmd = nCmd ? (WCHAR *)malloc(nCmd * sizeof(WCHAR)) : NULL;
            WCHAR *wCwd = nCwd ? (WCHAR *)malloc(nCwd * sizeof(WCHAR)) : NULL;
            if (nApp) MultiByteToWideChar(CP_ACP, 0, app, -1, wApp, nApp);
            if (nCmd) MultiByteToWideChar(CP_ACP, 0, cmd, -1, wCmd, nCmd);
            if (nCwd) MultiByteToWideChar(CP_ACP, 0, cwd, -1, wCwd, nCwd);
            STARTUPINFOW wsi;
            memset(&wsi, 0, sizeof(wsi));
            wsi.cb = sizeof(wsi);
            /* We cannot translate all STARTUPINFOA fields perfectly; only handle the common case (si == NULL or basic). */
            if (si) {
                wsi.dwFlags = si->dwFlags & ~STARTF_USESTDHANDLES;
                wsi.wShowWindow = si->wShowWindow;
                wsi.dwX = si->dwX; wsi.dwY = si->dwY; wsi.dwXSize = si->dwXSize; wsi.dwYSize = si->dwYSize;
                wsi.dwXCountChars = si->dwXCountChars; wsi.dwYCountChars = si->dwYCountChars;
                wsi.dwFillAttribute = si->dwFillAttribute;
                wsi.lpTitle = NULL;
            }
            /* Interpret the ANSI env block as UTF-8/ANSI: convert to wide */
            size_t envLen = 0;
            {
                const char *q = (const char *)env;
                while (*q) { envLen += strlen(q) + 1; q += strlen(q) + 1; }
                envLen += 1;
            }
            int wEnvLen = MultiByteToWideChar(CP_ACP, 0, (const char *)env, (int)envLen, NULL, 0);
            WCHAR *wEnv = (WCHAR *)malloc(wEnvLen * sizeof(WCHAR));
            if (wEnv) MultiByteToWideChar(CP_ACP, 0, (const char *)env, (int)envLen, wEnv, wEnvLen);
            BOOL ce = FALSE;
            LPVOID useEnv = wEnv ? build_env_block(wEnv, &ce) : NULL;
            BOOL ok = hook_CreateProcessW(wApp, wCmd, pa, ta, inherit, flags | CREATE_SUSPENDED, useEnv, wCwd, si ? &wsi : NULL, pi);
            if (ce) free(useEnv);
            free(wEnv); free(wApp); free(wCmd); free(wCwd);
            if (ok && !wantSuspended) ResumeThread(pi->hThread);
            return ok;
        } else {
            /* NULL env: switch to wide API so our env vars are propagated */
            int nApp = app ? MultiByteToWideChar(CP_ACP, 0, app, -1, NULL, 0) : 0;
            int nCmd = cmd ? MultiByteToWideChar(CP_ACP, 0, cmd, -1, NULL, 0) : 0;
            int nCwd = cwd ? MultiByteToWideChar(CP_ACP, 0, cwd, -1, NULL, 0) : 0;
            WCHAR *wApp = nApp ? (WCHAR *)malloc(nApp * sizeof(WCHAR)) : NULL;
            WCHAR *wCmd = nCmd ? (WCHAR *)malloc(nCmd * sizeof(WCHAR)) : NULL;
            WCHAR *wCwd = nCwd ? (WCHAR *)malloc(nCwd * sizeof(WCHAR)) : NULL;
            if (nApp) MultiByteToWideChar(CP_ACP, 0, app, -1, wApp, nApp);
            if (nCmd) MultiByteToWideChar(CP_ACP, 0, cmd, -1, wCmd, nCmd);
            if (nCwd) MultiByteToWideChar(CP_ACP, 0, cwd, -1, wCwd, nCwd);
            STARTUPINFOW wsi;
            memset(&wsi, 0, sizeof(wsi));
            wsi.cb = sizeof(wsi);
            if (si) {
                wsi.dwFlags = si->dwFlags & ~STARTF_USESTDHANDLES;
                wsi.wShowWindow = si->wShowWindow;
                wsi.dwX = si->dwX; wsi.dwY = si->dwY; wsi.dwXSize = si->dwXSize; wsi.dwYSize = si->dwYSize;
                wsi.dwXCountChars = si->dwXCountChars; wsi.dwYCountChars = si->dwYCountChars;
                wsi.dwFillAttribute = si->dwFillAttribute;
            }
            BOOL ok = hook_CreateProcessW(wApp, wCmd, pa, ta, inherit, flags | CREATE_SUSPENDED, NULL, wCwd, si ? &wsi : NULL, pi);
            free(wApp); free(wCmd); free(wCwd);
            if (ok && !wantSuspended) ResumeThread(pi->hThread);
            return ok;
        }
    }

    BOOL ok = real_CreateProcessA(app, cmd, pa, ta, inherit, flags | CREATE_SUSPENDED, env, cwd, si, pi);
    if (ok && g_ready) {
        inject_into_child(pi->hProcess);
        if (!wantSuspended) ResumeThread(pi->hThread);
    }
    return ok;
    (void)merged;
    (void)createdEnv;
}

/* ------------------------------------------------------------------ */
/* GetProcAddress hook (dynamic ws2_32 lookups)                        */
/* ------------------------------------------------------------------ */
typedef struct {
    const char *name;
    void *hook;
    void **real;
} HookEnt;

static void *hook_connect_ptr(void);
static void *hook_WSAConnect_ptr(void);
static void *hook_ConnectEx_ptr(void);
static void *hook_sendto_ptr(void);
static void *hook_WSASendTo_ptr(void);
static void *hook_bind_ptr(void);

static HookEnt g_ws2_hooks[] = {
    {"connect", NULL, (void **)&real_connect},
    {"WSAConnect", NULL, (void **)&real_WSAConnect},
    {"ConnectEx", NULL, (void **)&real_ConnectEx},
    {"sendto", NULL, (void **)&real_sendto},
    {"WSASendTo", NULL, (void **)&real_WSASendTo},
    {"bind", NULL, (void **)&real_bind},
};
static const int g_ws2_hook_count = (int)(sizeof(g_ws2_hooks) / sizeof(g_ws2_hooks[0]));

static void init_hook_table(void) {
    g_ws2_hooks[0].hook = (void *)hook_connect;
    g_ws2_hooks[1].hook = (void *)hook_WSAConnect;
    g_ws2_hooks[2].hook = (void *)hook_ConnectEx;
    g_ws2_hooks[3].hook = (void *)hook_sendto;
    g_ws2_hooks[4].hook = (void *)hook_WSASendTo;
    g_ws2_hooks[5].hook = (void *)hook_bind;
}

static void *ws2_hook_for(const char *name) {
    for (int i = 0; i < g_ws2_hook_count; i++) {
        if (strcmp(g_ws2_hooks[i].name, name) == 0) return g_ws2_hooks[i].hook;
    }
    return NULL;
}

static FARPROC WINAPI hook_GetProcAddress(HMODULE h, LPCSTR name) {
    if (g_ready && h && name && (ULONG_PTR)name > 0xFFFF) {
        HMODULE ws2 = GetModuleHandleA("ws2_32.dll");
        if (h == ws2) {
            void *hk = ws2_hook_for(name);
            if (hk) return (FARPROC)hk;
        }
        if (strcmp(name, "CreateProcessW") == 0) return (FARPROC)hook_CreateProcessW;
        if (strcmp(name, "CreateProcessA") == 0) return (FARPROC)hook_CreateProcessA;
    }
    return real_GetProcAddress(h, name);
}

/* ------------------------------------------------------------------ */
/* IAT patching                                                        */
/* ------------------------------------------------------------------ */
static CRITICAL_SECTION g_lock;

static void patch_module(HMODULE mod) {
    if (!mod || mod == g_self) return;
    BYTE *base = (BYTE *)mod;
    IMAGE_DOS_HEADER *dos = (IMAGE_DOS_HEADER *)base;
    if (dos->e_magic != IMAGE_DOS_SIGNATURE) return;
    IMAGE_NT_HEADERS *nt = (IMAGE_NT_HEADERS *)(base + dos->e_lfanew);
    if (nt->Signature != IMAGE_NT_SIGNATURE) return;
    DWORD rva = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT].VirtualAddress;
    if (!rva) return;
    IMAGE_IMPORT_DESCRIPTOR *desc = (IMAGE_IMPORT_DESCRIPTOR *)(base + rva);
    HMODULE ws2 = GetModuleHandleA("ws2_32.dll");
    for (; desc->Name; desc++) {
        const char *dll = (const char *)(base + desc->Name);
        BOOL is_ws2 = (ws2 && (HMODULE)GetModuleHandleA(dll) == ws2) || _stricmp(dll, "ws2_32.dll") == 0;
        IMAGE_THUNK_DATA *iat = (IMAGE_THUNK_DATA *)(base + desc->FirstThunk);
        IMAGE_THUNK_DATA *intt = desc->OriginalFirstThunk ? (IMAGE_THUNK_DATA *)(base + desc->OriginalFirstThunk) : iat;
        if (!intt) continue;
        for (int i = 0; intt[i].u1.Function; i++) {
            if (IMAGE_SNAP_BY_ORDINAL(intt[i].u1.Ordinal)) continue;
            IMAGE_IMPORT_BY_NAME *ibn = (IMAGE_IMPORT_BY_NAME *)(base + intt[i].u1.AddressOfData);
            const char *fn = (const char *)ibn->Name;
            void *newfn = NULL;
            void **realslot = NULL;
            if (is_ws2) {
                for (int k = 0; k < g_ws2_hook_count; k++) {
                    if (strcmp(g_ws2_hooks[k].name, fn) == 0) {
                        newfn = g_ws2_hooks[k].hook;
                        realslot = g_ws2_hooks[k].real;
                        break;
                    }
                }
            } else {
                if (strcmp(fn, "GetProcAddress") == 0) {
                    newfn = (void *)hook_GetProcAddress;
                    realslot = (void **)&real_GetProcAddress;
                } else if (strcmp(fn, "CreateProcessW") == 0) {
                    newfn = (void *)hook_CreateProcessW;
                    realslot = (void **)&real_CreateProcessW;
                } else if (strcmp(fn, "CreateProcessA") == 0) {
                    newfn = (void *)hook_CreateProcessA;
                    realslot = (void **)&real_CreateProcessA;
                }
            }
            if (!newfn) continue;
            if ((void *)iat[i].u1.Function == newfn) continue;
            if (realslot && *realslot == NULL) *realslot = (void *)iat[i].u1.Function;
            DWORD old = 0;
            if (VirtualProtect(&iat[i].u1.Function, sizeof(void *), PAGE_READWRITE, &old)) {
                iat[i].u1.Function = (ULONG_PTR)newfn;
                DWORD tmp = 0;
                VirtualProtect(&iat[i].u1.Function, sizeof(void *), old, &tmp);
            }
        }
    }
}

/* LdrDllNotification queue */
typedef struct { USHORT Length; USHORT MaximumLength; PWSTR Buffer; } AL_UNICODE_STRING;
typedef struct _LDR_DLL_NOTIFICATION_DATA {
    ULONG Flags;
    const AL_UNICODE_STRING *FullDllName;
    const AL_UNICODE_STRING *BaseDllName;
    PVOID DllBase;
    ULONG SizeOfImage;
} LDR_DLL_NOTIFICATION_DATA;
typedef VOID (CALLBACK *LDR_NOTIFY_CALLBACK)(ULONG, const LDR_DLL_NOTIFICATION_DATA *, PVOID);
typedef LONG (NTAPI *LdrRegisterDllNotification_t)(ULONG, LDR_NOTIFY_CALLBACK, PVOID, PVOID *);

#define DLQ_SIZE 256
static volatile LONG g_dlq_w = 0;
static HMODULE g_dlq[DLQ_SIZE];
static HANDLE g_dlq_event = NULL;
static LDR_NOTIFY_CALLBACK g_notify_cb = NULL;

static VOID CALLBACK dll_notify_cb(ULONG reason, const LDR_DLL_NOTIFICATION_DATA *data, PVOID ctx) {
    (void)reason; (void)ctx;
    if (!data || !data->DllBase) return;
    LONG idx = InterlockedIncrement(&g_dlq_w) - 1;
    g_dlq[idx % DLQ_SIZE] = (HMODULE)data->DllBase;
    if (g_dlq_event) SetEvent(g_dlq_event);
}

static DWORD WINAPI patch_worker(LPVOID param) {
    (void)param;
    LONG seen = 0;
    for (;;) {
        WaitForSingleObject(g_dlq_event, 1000);
        LONG w = g_dlq_w;
        BOOL did = FALSE;
        while (seen < w) {
            HMODULE m = g_dlq[seen % DLQ_SIZE];
            seen++;
            EnterCriticalSection(&g_lock);
            patch_module(m);
            LeaveCriticalSection(&g_lock);
            did = TRUE;
        }
        (void)did;
        /* also refresh existing modules occasionally for lazily loaded imports */
        static int tick = 0;
        if (++tick >= 10) {
            tick = 0;
            HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, GetCurrentProcessId());
            if (snap != INVALID_HANDLE_VALUE) {
                MODULEENTRY32W me;
                memset(&me, 0, sizeof(me));
                me.dwSize = sizeof(me);
                EnterCriticalSection(&g_lock);
                if (Module32FirstW(snap, &me)) {
                    do { patch_module(me.hModule); } while (Module32NextW(snap, &me));
                }
                LeaveCriticalSection(&g_lock);
                CloseHandle(snap);
            }
        }
    }
    return 0;
}

/* ------------------------------------------------------------------ */
/* configuration loading                                               */
/* ------------------------------------------------------------------ */
static void copy_env_utf8(const WCHAR *name, char *dst, int dstsz) {
    WCHAR buf[256];
    DWORD n = GetEnvironmentVariableW(name, buf, 256);
    dst[0] = 0;
    if (n > 0 && n < 256) {
        WideCharToMultiByte(CP_UTF8, 0, buf, -1, dst, dstsz, NULL, NULL);
    }
}

static void load_cfg_file(void) {
    WCHAR dir[MAX_PATH], path[MAX_PATH];
    cfg_dir_path(dir, MAX_PATH);
    _snwprintf(path, MAX_PATH - 1, L"%s\\%lu.cfg", dir, (unsigned long)GetCurrentProcessId());
    path[MAX_PATH - 1] = 0;
    HANDLE h = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return;
    char buf[1024];
    DWORD got = 0;
    if (ReadFile(h, buf, sizeof(buf) - 1, &got, NULL)) {
        buf[got] = 0;
        char *line = buf;
        while (*line) {
            char *nl = strchr(line, '\n');
            if (nl) *nl = 0;
            size_t len = strlen(line);
            while (len > 0 && (line[len - 1] == '\r' || line[len - 1] == ' ')) line[--len] = 0;
            if (strncmp(line, "ip=", 3) == 0) { strncpy(g_cfg_ip, line + 3, sizeof(g_cfg_ip) - 1); }
            else if (strncmp(line, "ipv6=", 5) == 0) { strncpy(g_cfg_ip6, line + 5, sizeof(g_cfg_ip6) - 1); }
            else if (strncmp(line, "ifindex=", 8) == 0) { g_cfg_if = (DWORD)strtoul(line + 8, NULL, 10); }
            if (!nl) break;
            line = nl + 1;
        }
    }
    CloseHandle(h);
}

static void init_config(void) {
    copy_env_utf8(L"AUTOLAN_BIND_IP", g_cfg_ip, sizeof(g_cfg_ip));
    char ifbuf[32];
    copy_env_utf8(L"AUTOLAN_BIND_IFINDEX", ifbuf, sizeof(ifbuf));
    g_cfg_if = (DWORD)strtoul(ifbuf, NULL, 10);
    copy_env_utf8(L"AUTOLAN_BIND_IPV6", g_cfg_ip6, sizeof(g_cfg_ip6));

    if (!g_cfg_ip[0]) load_cfg_file();

    if (g_cfg_ip[0]) {
        g_bind4 = InetPtonA(AF_INET, g_cfg_ip, &g_ip4) == 1;
    }
    if (g_cfg_ip6[0]) {
        g_bind6 = InetPtonA(AF_INET6, g_cfg_ip6, &g_ip6) == 1;
    }
    if (g_cfg_ip[0]) SetEnvironmentVariableW(L"AUTOLAN_BIND_IP", NULL); /* re-set below from parsed */
    {
        WCHAR w[256];
        if (g_cfg_ip[0]) {
            MultiByteToWideChar(CP_UTF8, 0, g_cfg_ip, -1, w, 256);
            SetEnvironmentVariableW(L"AUTOLAN_BIND_IP", w);
        }
        if (g_cfg_if) {
            _snwprintf(w, 255, L"%lu", (unsigned long)g_cfg_if);
            SetEnvironmentVariableW(L"AUTOLAN_BIND_IFINDEX", w);
        }
        if (g_cfg_ip6[0]) {
            MultiByteToWideChar(CP_UTF8, 0, g_cfg_ip6, -1, w, 256);
            SetEnvironmentVariableW(L"AUTOLAN_BIND_IPV6", w);
        }
    }
}

static DWORD WINAPI init_thread(LPVOID param) {
    (void)param;
    init_config();
    if (!g_bind4 && !g_if4) {
        /* not configured for this process - do nothing */
        return 0;
    }

    HMODULE ws2 = LoadLibraryA("ws2_32.dll");
    if (!ws2) return 0;
    real_connect = (connect_t)(void *)GetProcAddress(ws2, "connect");
    real_WSAConnect = (WSAConnect_t)(void *)GetProcAddress(ws2, "WSAConnect");
    real_ConnectEx = (ConnectEx_t)(void *)GetProcAddress(ws2, "ConnectEx");
    real_sendto = (sendto_t)(void *)GetProcAddress(ws2, "sendto");
    real_WSASendTo = (WSASendTo_t)(void *)GetProcAddress(ws2, "WSASendTo");
    real_bind = (bind_t)(void *)GetProcAddress(ws2, "bind");
    HMODULE k32 = GetModuleHandleW(L"kernel32.dll");
    real_GetProcAddress = (GetProcAddress_t)(void *)GetProcAddress(k32, "GetProcAddress");
    real_CreateProcessW = (CreateProcessW_t)(void *)GetProcAddress(k32, "CreateProcessW");
    real_CreateProcessA = (CreateProcessA_t)(void *)GetProcAddress(k32, "CreateProcessA");

    if (!real_connect || !real_bind) return 0;

    init_hook_table();
    InitializeCriticalSection(&g_lock);

    /* patch all currently loaded modules */
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, GetCurrentProcessId());
    if (snap != INVALID_HANDLE_VALUE) {
        MODULEENTRY32W me;
        memset(&me, 0, sizeof(me));
        me.dwSize = sizeof(me);
        if (Module32FirstW(snap, &me)) {
            do { patch_module(me.hModule); } while (Module32NextW(snap, &me));
        }
        CloseHandle(snap);
    }

    /* watch future DLL loads */
    g_dlq_event = CreateEventW(NULL, FALSE, FALSE, NULL);
    HMODULE ntdll = GetModuleHandleW(L"ntdll.dll");
    LdrRegisterDllNotification_t reg = (LdrRegisterDllNotification_t)(void *)GetProcAddress(ntdll, "LdrRegisterDllNotification");
    if (reg) {
        PVOID cookie = NULL;
        g_notify_cb = dll_notify_cb;
        if (reg(0, dll_notify_cb, NULL, &cookie) != 0) {
            g_dlq_event = NULL;
        }
    }
    if (g_dlq_event) {
        HANDLE th = CreateThread(NULL, 0, patch_worker, NULL, 0, NULL);
        if (th) CloseHandle(th);
    }

    InterlockedExchange(&g_ready, 1);
    return 0;
}

/* ------------------------------------------------------------------ */
/* DllMain                                                             */
/* ------------------------------------------------------------------ */
BOOL WINAPI DllMain(HINSTANCE inst, DWORD reason, LPVOID reserved) {
    (void)reserved;
    if (reason == DLL_PROCESS_ATTACH) {
        g_self = inst;
        DisableThreadLibraryCalls(inst);
        if (GetModuleFileNameW(inst, g_dll_path, MAX_PATH) > 0) {
            WCHAR *slash = wcsrchr(g_dll_path, L'\\');
            if (slash) {
                size_t n = (size_t)(slash - g_dll_path);
                if (n >= MAX_PATH) n = MAX_PATH - 1;
                memcpy(g_dll_dir, g_dll_path, n * sizeof(WCHAR));
                g_dll_dir[n] = 0;
            }
        }
        HANDLE th = CreateThread(NULL, 0, init_thread, NULL, 0, NULL);
        if (th) CloseHandle(th);
    }
    return TRUE;
}
