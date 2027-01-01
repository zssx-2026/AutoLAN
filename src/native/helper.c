/*
 * Infinity AutoLAN - native helper
 *
 * Subcommands (all output single-line JSON unless noted):
 *   adapters
 *   metric <ifIndex> <metric> <auto 0|1> [v4|v6]
 *   best <ip>
 *   procs
 *   inject <pid> <dllDir> <ip> <ifIndex> <ipv6|->
 *   launch <dllDir> <ip> <ifIndex> <ipv6|-> -- <exe> [args...]
 *   dpapi-protect <base64-plain>
 *   dpapi-unprotect <base64-cipher>
 *   adapter-host <name> <ip> <prefix>
 *   adapter-remove <name>
 *   driver-install | driver-uninstall
 *   tun <name> <ip> <prefix> <config...>       (transparent forwarding daemon)
 */
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#define _CRT_SECURE_NO_WARNINGS
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <iphlpapi.h>
#include <netioapi.h>
#include <tlhelp32.h>
#include <psapi.h>
#include <wincrypt.h>
#include <shellapi.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#define OUT_INIT 8192

typedef struct {
    char *buf;
    size_t len;
    size_t cap;
} Str;

static void str_init(Str *s) {
    s->cap = OUT_INIT;
    s->buf = (char *)malloc(s->cap);
    s->buf[0] = 0;
    s->len = 0;
}
static void str_free(Str *s) { free(s->buf); s->buf = NULL; s->len = 0; s->cap = 0; }
static void str_need(Str *s, size_t extra) {
    if (s->len + extra + 1 > s->cap) {
        size_t nc = s->cap * 2;
        while (nc < s->len + extra + 1) nc *= 2;
        s->buf = (char *)realloc(s->buf, nc);
        s->cap = nc;
    }
}
static void str_puts(Str *s, const char *t) {
    size_t n = strlen(t);
    str_need(s, n);
    memcpy(s->buf + s->len, t, n);
    s->len += n;
    s->buf[s->len] = 0;
}
static void str_printf(Str *s, const char *fmt, ...) {
    char tmp[1024];
    va_list ap;
    va_start(ap, fmt);
    int n = vsnprintf(tmp, sizeof(tmp), fmt, ap);
    va_end(ap);
    if (n < 0) return;
    if ((size_t)n >= sizeof(tmp)) n = (int)sizeof(tmp) - 1;
    str_need(s, (size_t)n);
    memcpy(s->buf + s->len, tmp, (size_t)n);
    s->len += (size_t)n;
    s->buf[s->len] = 0;
}
static void str_json(Str *s, const char *t) {
    str_puts(s, "\"");
    for (const unsigned char *p = (const unsigned char *)t; *p; p++) {
        switch (*p) {
        case '"': str_puts(s, "\\\""); break;
        case '\\': str_puts(s, "\\\\"); break;
        case '\n': str_puts(s, "\\n"); break;
        case '\r': str_puts(s, "\\r"); break;
        case '\t': str_puts(s, "\\t"); break;
        default:
            if (*p < 0x20) str_printf(s, "\\u%04x", *p);
            else {
                char c[2] = {(char)*p, 0};
                str_puts(s, c);
            }
        }
    }
    str_puts(s, "\"");
}
static void wide_to_utf8(const WCHAR *w, char *out, int outsz) {
    if (!w || !w[0]) { out[0] = 0; return; }
    WideCharToMultiByte(CP_UTF8, 0, w, -1, out, outsz, NULL, NULL);
    out[outsz - 1] = 0;
}
static void str_json_w(Str *s, const WCHAR *w) {
    char utf8[1024];
    wide_to_utf8(w, utf8, sizeof(utf8));
    str_json(s, utf8);
}
static void ipv4_str(DWORD addr_net, char *out, int n) {
    struct in_addr a;
    a.s_addr = addr_net;
    inet_ntop(AF_INET, &a, out, n);
}

/* ------------------------------------------------------------------ */
/* configuration dir helper                                            */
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
static void ensure_dir(const WCHAR *path) {
    WCHAR tmp[MAX_PATH];
    _snwprintf(tmp, MAX_PATH - 1, L"%s", path);
    tmp[MAX_PATH - 1] = 0;
    for (WCHAR *p = tmp; *p; p++) {
        if (*p == L'\\') { *p = 0; CreateDirectoryW(tmp, NULL); *p = L'\\'; }
    }
    CreateDirectoryW(tmp, NULL);
}
static void ensure_cfg_dir(void) {
    WCHAR dir[MAX_PATH];
    cfg_dir_path(dir, MAX_PATH);
    WCHAR tmp[MAX_PATH];
    _snwprintf(tmp, MAX_PATH - 1, L"%s", dir);
    tmp[MAX_PATH - 1] = 0;
    /* create parent chain: ...\Infinity\AutoLAN */
    WCHAR *slash = wcsrchr(tmp, L'\\');
    if (slash) { *slash = 0; ensure_dir(tmp); }
    ensure_dir(dir);
}

/* ------------------------------------------------------------------ */
/* adapters                                                            */
/* ------------------------------------------------------------------ */
static const char *if_type_name(DWORD t) {
    switch (t) {
    case 6: return "ethernet";
    case 71: return "wifi";
    case 131: return "tunnel";
    case 23: return "ppp";
    case 24: return "loopback";
    case 53: return "virtual";
    case 243: return "wlan";
    case 244: return "wanppp";
    case 37: return "atm";
    case 144: return "ieee1394";
    default: return "other";
    }
}

static BOOL looks_virtual(const WCHAR *name, const WCHAR *desc, DWORD type) {
    if (type == 53 || type == 131 || type == 23 || type == 24) return TRUE;
    WCHAR low[512];
    _snwprintf(low, 511, L"%s %s", name ? name : L"", desc ? desc : L"");
    low[511] = 0;
    for (WCHAR *p = low; *p; p++) if (*p >= L'A' && *p <= L'Z') *p += 32;
    const WCHAR *keys[] = {L"tap", L"tun", L"wintun", L"wireguard", L"openvpn", L"vpn", L"virtual", L"vmware", L"vbox", L"hyper-v", L"teredo", L"isatap", L"wan miniport", L"zerotier", L"tailscale", L"loopback", L"bluetooth", NULL};
    for (int i = 0; keys[i]; i++) if (wcsstr(low, keys[i])) return TRUE;
    return FALSE;
}

static void cmd_adapters(void) {
    ULONG size = 32 * 1024;
    IP_ADAPTER_ADDRESSES *addrs = NULL;
    ULONG rc = ERROR_BUFFER_OVERFLOW;
    for (int tries = 0; tries < 4; tries++) {
        addrs = (IP_ADAPTER_ADDRESSES *)malloc(size);
        rc = GetAdaptersAddresses(AF_UNSPEC, GAA_FLAG_INCLUDE_GATEWAYS | GAA_FLAG_INCLUDE_PREFIX | GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST, NULL, addrs, &size);
        if (rc == NO_ERROR) break;
        free(addrs);
        addrs = NULL;
    }
    Str out;
    str_init(&out);
    str_puts(&out, "{\"adapters\":[");
    if (rc == NO_ERROR) {
        int first = 1;
        for (IP_ADAPTER_ADDRESSES *a = addrs; a; a = a->Next) {
            if (a->IfType == IF_TYPE_SOFTWARE_LOOPBACK || a->IfType == IF_TYPE_TUNNEL) {
                /* tunnel pseudo interfaces are not real adapters */
                if (a->IfType == IF_TYPE_TUNNEL) continue;
                continue;
            }
            if (!first) str_puts(&out, ",");
            first = 0;
            char guidStr[64], mac[32] = "";
            /* AdapterName is a char* string "{GUID}" */
            strncpy(guidStr, a->AdapterName ? a->AdapterName : "", 63);
            guidStr[63] = 0;
            char tmp[64];
            for (UINT i = 0; i < a->PhysicalAddressLength && i < 16; i++) {
                if (i) strcat(mac, "-");
                _snprintf(tmp, sizeof(tmp), "%02X", a->PhysicalAddress[i]);
                strcat(mac, tmp);
            }
            BOOL auto4 = TRUE, auto6 = TRUE;
            DWORD m4 = 0, m6 = 0;
            {
                MIB_IPINTERFACE_ROW row;
                memset(&row, 0, sizeof(row));
                row.Family = AF_INET;
                row.InterfaceLuid = a->Luid;
                if (GetIpInterfaceEntry(&row) == NO_ERROR) { auto4 = row.UseAutomaticMetric ? TRUE : FALSE; m4 = row.Metric; }
                memset(&row, 0, sizeof(row));
                row.Family = AF_INET6;
                row.InterfaceLuid = a->Luid;
                if (GetIpInterfaceEntry(&row) == NO_ERROR) { auto6 = row.UseAutomaticMetric ? TRUE : FALSE; m6 = row.Metric; }
            }
            str_puts(&out, "{");
            str_puts(&out, "\"guid\":"); str_json(&out, guidStr);
            str_puts(&out, ",\"name\":"); str_json_w(&out, a->FriendlyName);
            str_puts(&out, ",\"desc\":"); str_json_w(&out, a->Description);
            str_printf(&out, ",\"ifIndex\":%lu,\"ifType\":%lu,\"type\":\"%s\"", (unsigned long)a->IfIndex, (unsigned long)a->IfType, if_type_name(a->IfType));
            str_printf(&out, ",\"status\":\"%s\"", a->OperStatus == IfOperStatusUp ? "up" : (a->OperStatus == IfOperStatusDown ? "down" : (a->OperStatus == IfOperStatusDormant ? "dormant" : (a->OperStatus == IfOperStatusNotPresent ? "notpresent" : "other"))));
            str_puts(&out, ",\"mac\":"); str_json(&out, mac);
            str_printf(&out, ",\"speedMbps\":%llu,\"mtu\":%lu", (unsigned long long)(a->TransmitLinkSpeed / 1000000ULL), (unsigned long)a->Mtu);
            str_printf(&out, ",\"metric4\":%lu,\"auto4\":%s,\"metric6\":%lu,\"auto6\":%s", (unsigned long)m4, auto4 ? "true" : "false", (unsigned long)m6, auto6 ? "true" : "false");
            str_printf(&out, ",\"connected\":%s,\"virtual\":%s", (a->OperStatus == IfOperStatusUp) ? "true" : "false", looks_virtual(a->FriendlyName, a->Description, a->IfType) ? "true" : "false");
            /* ipv4 */
            str_puts(&out, ",\"ipv4\":[");
            int f4 = 1;
            for (IP_ADAPTER_UNICAST_ADDRESS *u = a->FirstUnicastAddress; u; u = u->Next) {
                if (u->Address.lpSockaddr->sa_family != AF_INET) continue;
                struct sockaddr_in *sin = (struct sockaddr_in *)u->Address.lpSockaddr;
                char ip[64];
                inet_ntop(AF_INET, &sin->sin_addr, ip, sizeof(ip));
                if (!f4) str_puts(&out, ",");
                f4 = 0;
                str_puts(&out, "{\"a\":"); str_json(&out, ip);
                str_printf(&out, ",\"p\":%lu}", (unsigned long)u->OnLinkPrefixLength);
            }
            str_puts(&out, "]");
            /* ipv6 */
            str_puts(&out, ",\"ipv6\":[");
            int f6 = 1;
            for (IP_ADAPTER_UNICAST_ADDRESS *u = a->FirstUnicastAddress; u; u = u->Next) {
                if (u->Address.lpSockaddr->sa_family != AF_INET6) continue;
                struct sockaddr_in6 *sin6 = (struct sockaddr_in6 *)u->Address.lpSockaddr;
                /* skip link-local unless nothing else, skip deprecated? keep all non-linklocal */
                BOOL ll = sin6->sin6_addr.s6_addr[0] == 0xfe && (sin6->sin6_addr.s6_addr[1] & 0xc0) == 0x80;
                char ip[96];
                inet_ntop(AF_INET6, &sin6->sin6_addr, ip, sizeof(ip));
                if (!f6) str_puts(&out, ",");
                f6 = 0;
                str_puts(&out, "{\"a\":"); str_json(&out, ip);
                str_printf(&out, ",\"p\":%lu,\"ll\":%s}", (unsigned long)u->OnLinkPrefixLength, ll ? "true" : "false");
            }
            str_puts(&out, "]");
            /* gateway4 */
            char gw4[64] = "", gw6[96] = "";
            for (IP_ADAPTER_GATEWAY_ADDRESS *g = a->FirstGatewayAddress; g; g = g->Next) {
                if (g->Address.lpSockaddr->sa_family == AF_INET && !gw4[0]) {
                    struct sockaddr_in *sin = (struct sockaddr_in *)g->Address.lpSockaddr;
                    inet_ntop(AF_INET, &sin->sin_addr, gw4, sizeof(gw4));
                } else if (g->Address.lpSockaddr->sa_family == AF_INET6 && !gw6[0]) {
                    struct sockaddr_in6 *sin6 = (struct sockaddr_in6 *)g->Address.lpSockaddr;
                    inet_ntop(AF_INET6, &sin6->sin6_addr, gw6, sizeof(gw6));
                }
            }
            str_puts(&out, ",\"gw4\":"); str_json(&out, gw4);
            str_puts(&out, ",\"gw6\":"); str_json(&out, gw6);
            /* dns */
            str_puts(&out, ",\"dns4\":[");
            int fd = 1;
            for (IP_ADAPTER_DNS_SERVER_ADDRESS *d = a->FirstDnsServerAddress; d; d = d->Next) {
                if (d->Address.lpSockaddr->sa_family != AF_INET) continue;
                struct sockaddr_in *sin = (struct sockaddr_in *)d->Address.lpSockaddr;
                char ip[64];
                inet_ntop(AF_INET, &sin->sin_addr, ip, sizeof(ip));
                if (!fd) str_puts(&out, ",");
                fd = 0;
                str_json(&out, ip);
            }
            str_puts(&out, "]");

            str_puts(&out, "}");
        }
    }
    free(addrs);
    str_puts(&out, "]}");
    puts(out.buf);
    str_free(&out);
}

/* ------------------------------------------------------------------ */
/* metric                                                              */
/* ------------------------------------------------------------------ */
static int run_hidden(WCHAR *cmd) {
    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    memset(&si, 0, sizeof(si));
    memset(&pi, 0, sizeof(pi));
    si.cb = sizeof(si);
    BOOL ok = CreateProcessW(NULL, cmd, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi);
    if (!ok) return -1;
    WaitForSingleObject(pi.hProcess, 8000);
    DWORD code = 1;
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return (int)code;
}

static int cmd_metric(DWORD ifindex, DWORD metric, BOOL autoFlag, int family) {
    DWORD rc = ERROR_INVALID_PARAMETER;
    for (int attempt = 0; attempt < 2 && rc != NO_ERROR; attempt++) {
        MIB_IPINTERFACE_ROW row;
        memset(&row, 0, sizeof(row));
        InitializeIpInterfaceEntry(&row);
        row.Family = (family == 6) ? AF_INET6 : AF_INET;
        row.InterfaceIndex = ifindex;
        rc = GetIpInterfaceEntry(&row);
        if (rc != NO_ERROR) break;
        row.UseAutomaticMetric = autoFlag ? TRUE : FALSE;
        if (!autoFlag) row.Metric = metric;
        row.SitePrefixLength = 0;
        rc = SetIpInterfaceEntry(&row);
    }
    if (rc != NO_ERROR) {
        /* fallback: netsh (works on all Windows 10/11 builds) */
        WCHAR cmd[512];
        if (autoFlag) {
            _snwprintf(cmd, 511, L"netsh.exe interface ipv%ls set interface interface=%lu metric=automatic", family == 6 ? L"6" : L"4", (unsigned long)ifindex);
        } else {
            _snwprintf(cmd, 511, L"netsh.exe interface ipv%ls set interface interface=%lu metric=%lu", family == 6 ? L"6" : L"4", (unsigned long)ifindex, (unsigned long)metric);
        }
        cmd[511] = 0;
        int code = run_hidden(cmd);
        if (code == 0) rc = NO_ERROR;
    }
    printf("{\"ok\":%s,\"error\":%lu}\n", rc == NO_ERROR ? "true" : "false", (unsigned long)rc);
    return rc == NO_ERROR ? 0 : 1;
}

/* ------------------------------------------------------------------ */
/* best interface                                                      */
/* ------------------------------------------------------------------ */
static int cmd_best(const char *ip) {
    struct sockaddr_in sa;
    memset(&sa, 0, sizeof(sa));
    sa.sin_family = AF_INET;
    if (inet_pton(AF_INET, ip, &sa.sin_addr) != 1) {
        printf("{\"ok\":false,\"error\":\"bad ip\"}\n");
        return 1;
    }
    DWORD idx = 0;
    DWORD rc = GetBestInterfaceEx((struct sockaddr *)&sa, &idx);
    printf("{\"ok\":%s,\"ifIndex\":%lu,\"error\":%lu}\n", rc == NO_ERROR ? "true" : "false", (unsigned long)idx, (unsigned long)rc);
    return rc == NO_ERROR ? 0 : 1;
}

/* ------------------------------------------------------------------ */
/* processes + endpoints                                               */
/* ------------------------------------------------------------------ */
static void cmd_procs(void) {
    Str out;
    str_init(&out);
    str_puts(&out, "{\"procs\":[");

    /* endpoint tables */
    DWORD tcpSize = 0;
    GetExtendedTcpTable(NULL, &tcpSize, FALSE, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0);
    MIB_TCPTABLE_OWNER_PID *tcp = (MIB_TCPTABLE_OWNER_PID *)malloc(tcpSize + 4096);
    DWORD tcpLen = tcpSize + 4096;
    if (GetExtendedTcpTable(tcp, &tcpLen, FALSE, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0) != NO_ERROR) tcp->dwNumEntries = 0;

    DWORD udpSize = 0;
    GetExtendedUdpTable(NULL, &udpSize, FALSE, AF_INET, UDP_TABLE_OWNER_PID, 0);
    MIB_UDPTABLE_OWNER_PID *udp = (MIB_UDPTABLE_OWNER_PID *)malloc(udpSize + 4096);
    DWORD udpLen = udpSize + 4096;
    if (GetExtendedUdpTable(udp, &udpLen, FALSE, AF_INET, UDP_TABLE_OWNER_PID, 0) != NO_ERROR) udp->dwNumEntries = 0;

    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap != INVALID_HANDLE_VALUE) {
        PROCESSENTRY32W pe;
        memset(&pe, 0, sizeof(pe));
        pe.dwSize = sizeof(pe);
        BOOL ok = Process32FirstW(snap, &pe);
        int first = 1;
        while (ok) {
            if (!first) str_puts(&out, ",");
            first = 0;
            WCHAR path[MAX_PATH] = {0};
            HANDLE hp = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pe.th32ProcessID);
            if (hp) {
                DWORD plen = MAX_PATH;
                QueryFullProcessImageNameW(hp, 0, path, &plen);
                CloseHandle(hp);
            }
            str_printf(&out, "{\"p\":%lu,\"pp\":%lu,\"n\":", (unsigned long)pe.th32ProcessID, (unsigned long)pe.th32ParentProcessID);
            str_json_w(&out, pe.szExeFile);
            str_puts(&out, ",\"path\":");
            str_json_w(&out, path);
            str_puts(&out, ",\"t\":[");
            int ft = 1;
            for (DWORD i = 0; i < tcp->dwNumEntries; i++) {
                MIB_TCPROW_OWNER_PID *r = &tcp->table[i];
                if (r->dwOwningPid != pe.th32ProcessID) continue;
                char la[64], ra[64];
                ipv4_str(r->dwLocalAddr, la, sizeof(la));
                ipv4_str(r->dwRemoteAddr, ra, sizeof(ra));
                if (!ft) str_puts(&out, ",");
                ft = 0;
                str_printf(&out, "[\"%s\",%u,\"%s\",%u,%lu]", la, ntohs((u_short)r->dwLocalPort), ra, ntohs((u_short)r->dwRemotePort), (unsigned long)r->dwState);
            }
            str_puts(&out, "],\"u\":[");
            int fu = 1;
            for (DWORD i = 0; i < udp->dwNumEntries; i++) {
                MIB_UDPROW_OWNER_PID *r = &udp->table[i];
                if (r->dwOwningPid != pe.th32ProcessID) continue;
                char la[64];
                ipv4_str(r->dwLocalAddr, la, sizeof(la));
                if (!fu) str_puts(&out, ",");
                fu = 0;
                str_printf(&out, "[\"%s\",%u]", la, ntohs((u_short)r->dwLocalPort));
            }
            str_puts(&out, "]}");
            ok = Process32NextW(snap, &pe);
        }
        CloseHandle(snap);
    }
    str_puts(&out, "]}");
    puts(out.buf);
    str_free(&out);
    free(tcp);
    free(udp);
}

/* ------------------------------------------------------------------ */
/* injection / launch                                                  */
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
        USHORT pm = 0, nm = 0;
        if (fn(hProcess, &pm, &nm)) return pm == IMAGE_FILE_MACHINE_I386;
    }
    BOOL wow = FALSE;
    if (IsWow64Process(hProcess, &wow)) return wow && (sizeof(void *) == 8);
    return FALSE;
}

static int inject_pid(DWORD pid, const WCHAR *dllDir, const char *ip, DWORD ifindex, const char *ipv6, BOOL writeCfg) {
    if (writeCfg) {
        ensure_cfg_dir();
        WCHAR dir[MAX_PATH], path[MAX_PATH];
        cfg_dir_path(dir, MAX_PATH);
        _snwprintf(path, MAX_PATH - 1, L"%s\\%lu.cfg", dir, (unsigned long)pid);
        path[MAX_PATH - 1] = 0;
        char buf[512];
        _snprintf(buf, sizeof(buf), "ip=%s\nifindex=%lu\nipv6=%s\n", ip ? ip : "", (unsigned long)ifindex, ipv6 ? ipv6 : "");
        HANDLE f = CreateFileW(path, GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
        if (f != INVALID_HANDLE_VALUE) {
            DWORD wr = 0;
            WriteFile(f, buf, (DWORD)strlen(buf), &wr, NULL);
            CloseHandle(f);
        }
    }
    HANDLE hp = OpenProcess(PROCESS_CREATE_THREAD | PROCESS_VM_OPERATION | PROCESS_VM_WRITE | PROCESS_VM_READ | PROCESS_QUERY_INFORMATION | SYNCHRONIZE, FALSE, pid);
    if (!hp) {
        printf("{\"ok\":false,\"stage\":\"open\",\"error\":%lu,\"pid\":%lu}\n", (unsigned long)GetLastError(), (unsigned long)pid);
        return 1;
    }
    WCHAR dll[MAX_PATH];
    if (is_target_wow64(hp)) _snwprintf(dll, MAX_PATH - 1, L"%s\\AutoLANHook32.dll", dllDir);
    else _snwprintf(dll, MAX_PATH - 1, L"%s\\AutoLANHook64.dll", dllDir);
    dll[MAX_PATH - 1] = 0;
    if (GetFileAttributesW(dll) == INVALID_FILE_ATTRIBUTES) {
        char d8[MAX_PATH * 2];
        wide_to_utf8(dll, d8, sizeof(d8));
        printf("{\"ok\":false,\"stage\":\"dllmissing\",\"dll\":\"%s\"}\n", d8);
        CloseHandle(hp);
        return 1;
    }
    SIZE_T bytes = (wcslen(dll) + 1) * sizeof(WCHAR);
    void *mem = VirtualAllocEx(hp, NULL, bytes, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
    if (!mem) {
        printf("{\"ok\":false,\"stage\":\"valloc\",\"error\":%lu}\n", (unsigned long)GetLastError());
        CloseHandle(hp);
        return 1;
    }
    BOOL wr = WriteProcessMemory(hp, mem, dll, bytes, NULL);
    HMODULE k32 = GetModuleHandleW(L"kernel32.dll");
    void *loadLib = (void *)GetProcAddress(k32, "LoadLibraryW");
    HANDLE th = NULL;
    if (wr) th = CreateRemoteThread(hp, NULL, 0, (LPTHREAD_START_ROUTINE)loadLib, mem, 0, NULL);
    if (!th) {
        printf("{\"ok\":false,\"stage\":\"thread\",\"error\":%lu}\n", (unsigned long)GetLastError());
        VirtualFreeEx(hp, mem, 0, MEM_RELEASE);
        CloseHandle(hp);
        return 1;
    }
    WaitForSingleObject(th, 6000);
    DWORD exitCode = 0;
    GetExitCodeThread(th, &exitCode);
    CloseHandle(th);
    VirtualFreeEx(hp, mem, 0, MEM_RELEASE);
    CloseHandle(hp);
    char d8[MAX_PATH * 2];
    wide_to_utf8(dll, d8, sizeof(d8));
    printf("{\"ok\":%s,\"pid\":%lu,\"module\":\"%s\"%s%lu}\n", exitCode ? "true" : "false", (unsigned long)pid, d8, exitCode ? "" : ",\"error\":", exitCode ? 0UL : (unsigned long)GetLastError());
    return exitCode ? 0 : 1;
}

static int cmd_inject(int argc, char **argv) {
    if (argc < 7) { printf("{\"ok\":false,\"error\":\"args\"}\n"); return 1; }
    DWORD pid = (DWORD)strtoul(argv[2], NULL, 10);
    WCHAR dllDir[MAX_PATH];
    MultiByteToWideChar(CP_UTF8, 0, argv[3], -1, dllDir, MAX_PATH);
    const char *ip = argv[4];
    DWORD ifindex = (DWORD)strtoul(argv[5], NULL, 10);
    const char *ipv6 = (argc > 6 && strcmp(argv[6], "-") != 0) ? argv[6] : "";
    return inject_pid(pid, dllDir, ip, ifindex, ipv6, TRUE);
}

static BOOL enable_priv(const WCHAR *name) {
    HANDLE tok;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &tok)) return FALSE;
    TOKEN_PRIVILEGES tp;
    LUID luid;
    BOOL ok = FALSE;
    if (LookupPrivilegeValueW(NULL, name, &luid)) {
        tp.PrivilegeCount = 1;
        tp.Privileges[0].Luid = luid;
        tp.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
        ok = AdjustTokenPrivileges(tok, FALSE, &tp, sizeof(tp), NULL, NULL) && GetLastError() == ERROR_SUCCESS;
    }
    CloseHandle(tok);
    return ok;
}

static BOOL is_elevated(void) {
    HANDLE tok;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &tok)) return FALSE;
    TOKEN_ELEVATION e;
    DWORD sz = sizeof(e);
    BOOL ok = GetTokenInformation(tok, TokenElevation, &e, sizeof(e), &sz);
    CloseHandle(tok);
    return ok && e.TokenIsElevated;
}

static void quote_arg(Str *out, const WCHAR *arg) {
    BOOL need = (arg[0] == 0);
    for (const WCHAR *p = arg; *p; p++) if (*p == L' ' || *p == L'\t' || *p == L'"') need = TRUE;
    char *utf8 = (char *)malloc(wcslen(arg) * 3 + 8);
    wide_to_utf8(arg, utf8, (int)(wcslen(arg) * 3 + 8));
    if (!need) { str_puts(out, utf8); free(utf8); return; }
    str_puts(out, "\"");
    size_t len = strlen(utf8);
    size_t bs = 0;
    for (size_t i = 0; i <= len; i++) {
        char c = utf8[i];
        if (c == '\\') { bs++; continue; }
        if (c == '"') {
            for (size_t k = 0; k < bs * 2 + 1; k++) str_puts(out, "\\");
            str_puts(out, "\"");
            bs = 0;
            continue;
        }
        if (c == 0) {
            for (size_t k = 0; k < bs * 2; k++) str_puts(out, "\\");
        } else {
            for (size_t k = 0; k < bs; k++) str_puts(out, "\\");
        }
        bs = 0;
        if (c) { char cc[2] = {c, 0}; str_puts(out, cc); }
    }
    str_puts(out, "\"");
    free(utf8);
}

static WCHAR *build_env_w(const char *ip, DWORD ifindex, const char *ipv6) {
    WCHAR *block = GetEnvironmentStringsW();
    WCHAR **items = NULL;
    size_t count = 0, cap = 0;
    WCHAR own[4][160];
    _snwprintf(own[0], 159, L"AUTOLAN_BIND_IP=%hs", ip);
    _snwprintf(own[1], 159, L"AUTOLAN_BIND_IFINDEX=%lu", (unsigned long)ifindex);
    _snwprintf(own[2], 159, L"AUTOLAN_BIND_IPV6=%hs", ipv6 ? ipv6 : "");
    own[0][159] = own[1][159] = own[2][159] = 0;
    WCHAR *p = block;
    while (*p) {
        size_t len = wcslen(p);
        BOOL ours = _wcsnicmp(p, L"AUTOLAN_BIND_IP=", 16) == 0 || _wcsnicmp(p, L"AUTOLAN_BIND_IFINDEX=", 21) == 0 || _wcsnicmp(p, L"AUTOLAN_BIND_IPV6=", 18) == 0;
        if (!ours) {
            if (count + 4 >= cap) { cap = cap ? cap * 2 : 128; items = (WCHAR **)realloc(items, cap * sizeof(WCHAR *)); }
            items[count++] = p;
        }
        p += len + 1;
    }
    if (count + 4 >= cap) { cap = cap ? cap + 8 : 128; items = (WCHAR **)realloc(items, cap * sizeof(WCHAR *)); }
    items[count++] = own[0];
    items[count++] = own[1];
    items[count++] = own[2];
    /* sort */
    for (size_t i = 1; i < count; i++) {
        WCHAR *key = items[i];
        size_t j = i;
        while (j > 0 && _wcsicmp(items[j - 1], key) > 0) { items[j] = items[j - 1]; j--; }
        items[j] = key;
    }
    size_t total = 1;
    for (size_t i = 0; i < count; i++) total += wcslen(items[i]) + 1;
    WCHAR *out = (WCHAR *)malloc(total * sizeof(WCHAR));
    WCHAR *w = out;
    for (size_t i = 0; i < count; i++) {
        size_t len = wcslen(items[i]);
        memcpy(w, items[i], (len + 1) * sizeof(WCHAR));
        w += len + 1;
    }
    *w = 0;
    free(items);
    FreeEnvironmentStringsW(block);
    return out;
}

static BOOL create_deelevated(LPCWSTR exe, LPWSTR cmdline, LPVOID env, LPCWSTR cwd, STARTUPINFOW *si, PROCESS_INFORMATION *pi) {
    if (!is_elevated()) return FALSE;
    enable_priv(L"SeDebugPrivilege");
    DWORD mySession = 0;
    ProcessIdToSessionId(GetCurrentProcessId(), &mySession);
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return FALSE;
    PROCESSENTRY32W pe;
    memset(&pe, 0, sizeof(pe));
    pe.dwSize = sizeof(pe);
    DWORD explorerPid = 0;
    if (Process32FirstW(snap, &pe)) {
        do {
            if (_wcsicmp(pe.szExeFile, L"explorer.exe") == 0) {
                DWORD s = 0;
                if (ProcessIdToSessionId(pe.th32ProcessID, &s) && s == mySession) { explorerPid = pe.th32ProcessID; break; }
            }
        } while (Process32NextW(snap, &pe));
    }
    CloseHandle(snap);
    if (!explorerPid) return FALSE;
    HANDLE hp = OpenProcess(PROCESS_QUERY_INFORMATION, FALSE, explorerPid);
    if (!hp) return FALSE;
    HANDLE tok = NULL;
    BOOL ok = FALSE;
    if (OpenProcessToken(hp, TOKEN_DUPLICATE | TOKEN_QUERY, &tok)) {
        HANDLE dup = NULL;
        if (DuplicateTokenEx(tok, MAXIMUM_ALLOWED, NULL, SecurityImpersonation, TokenPrimary, &dup)) {
            typedef BOOL (WINAPI *CreateProcessWithTokenW_t)(HANDLE, DWORD, LPCWSTR, LPWSTR, DWORD, LPVOID, LPCWSTR, LPSTARTUPINFOW, LPPROCESS_INFORMATION);
            CreateProcessWithTokenW_t cpwt = (CreateProcessWithTokenW_t)(void *)GetProcAddress(GetModuleHandleW(L"advapi32.dll"), "CreateProcessWithTokenW");
            if (cpwt) {
                ok = cpwt(dup, LOGON_WITH_PROFILE, exe, cmdline, CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT, env, cwd, si, pi);
            }
            CloseHandle(dup);
        }
        CloseHandle(tok);
    }
    CloseHandle(hp);
    return ok;
}

static int cmd_launch(int argc, char **argv) {
    /* launch <dllDir> <ip> <ifIndex> <ipv6|-> -- <exe> [args...] */
    if (argc < 9 || strcmp(argv[6], "--") != 0) { printf("{\"ok\":false,\"error\":\"args\"}\n"); return 1; }
    WCHAR dllDir[MAX_PATH];
    MultiByteToWideChar(CP_UTF8, 0, argv[2], -1, dllDir, MAX_PATH);
    const char *ip = argv[3];
    DWORD ifindex = (DWORD)strtoul(argv[4], NULL, 10);
    const char *ipv6 = strcmp(argv[5], "-") == 0 ? "" : argv[5];
    WCHAR exe[MAX_PATH * 2];
    MultiByteToWideChar(CP_UTF8, 0, argv[7], -1, exe, MAX_PATH * 2 - 1);
    exe[MAX_PATH * 2 - 1] = 0;

    Str cmd;
    str_init(&cmd);
    quote_arg(&cmd, exe);
    for (int i = 8; i < argc; i++) {
        str_puts(&cmd, " ");
        WCHAR warg[2048];
        MultiByteToWideChar(CP_UTF8, 0, argv[i], -1, warg, 2047);
        warg[2047] = 0;
        quote_arg(&cmd, warg);
    }
    WCHAR *wcmd = (WCHAR *)malloc((strlen(cmd.buf) + 2) * sizeof(WCHAR));
    MultiByteToWideChar(CP_UTF8, 0, cmd.buf, -1, wcmd, (int)(strlen(cmd.buf) + 2));
    WCHAR cwd[MAX_PATH * 2];
    wcscpy(cwd, exe);
    WCHAR *lastSlash = wcsrchr(cwd, L'\\');
    if (lastSlash) *lastSlash = 0; else wcscpy(cwd, L"C:\\");
    WCHAR *env = build_env_w(ip, ifindex, ipv6);

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    memset(&si, 0, sizeof(si));
    memset(&pi, 0, sizeof(pi));
    si.cb = sizeof(si);
    const char *method = "direct";
    BOOL ok = FALSE;
    if (is_elevated()) {
        ok = create_deelevated(exe, wcmd, env, cwd, &si, &pi);
        if (ok) method = "token";
    }
    if (!ok) {
        ok = CreateProcessW(exe, wcmd, NULL, NULL, FALSE, CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT, env, cwd, &si, &pi);
        if (ok) method = is_elevated() ? "direct-elevated" : "direct";
    }
    DWORD err = GetLastError();
    free(env);
    str_free(&cmd);
    free(wcmd);
    if (!ok) {
        printf("{\"ok\":false,\"stage\":\"create\",\"error\":%lu}\n", (unsigned long)err);
        return 1;
    }
    /* inject into the suspended child */
    {
        /* reuse inject logic without cfg file: write env already; just inject */
        WCHAR dll[MAX_PATH];
        if (is_target_wow64(pi.hProcess)) _snwprintf(dll, MAX_PATH - 1, L"%s\\AutoLANHook32.dll", dllDir);
        else _snwprintf(dll, MAX_PATH - 1, L"%s\\AutoLANHook64.dll", dllDir);
        dll[MAX_PATH - 1] = 0;
        SIZE_T bytes = (wcslen(dll) + 1) * sizeof(WCHAR);
        void *mem = VirtualAllocEx(pi.hProcess, NULL, bytes, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
        if (mem) {
            WriteProcessMemory(pi.hProcess, mem, dll, bytes, NULL);
            HMODULE k32 = GetModuleHandleW(L"kernel32.dll");
            void *loadLib = (void *)GetProcAddress(k32, "LoadLibraryW");
            HANDLE th = CreateRemoteThread(pi.hProcess, NULL, 0, (LPTHREAD_START_ROUTINE)loadLib, mem, 0, NULL);
            if (th) { WaitForSingleObject(th, 6000); CloseHandle(th); }
            VirtualFreeEx(pi.hProcess, mem, 0, MEM_RELEASE);
        }
    }
    ResumeThread(pi.hThread);
    printf("{\"ok\":true,\"pid\":%lu,\"method\":\"%s\"}\n", (unsigned long)pi.dwProcessId, method);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return 0;
}

/* ------------------------------------------------------------------ */
/* DPAPI                                                               */
/* ------------------------------------------------------------------ */
static int cmd_dpapi_protect(const char *b64) {
    DWORD binLen = 0;
    CryptStringToBinaryA(b64, 0, CRYPT_STRING_BASE64, NULL, &binLen, NULL, NULL);
    BYTE *bin = (BYTE *)malloc(binLen + 1);
    CryptStringToBinaryA(b64, 0, CRYPT_STRING_BASE64, bin, &binLen, NULL, NULL);
    DATA_BLOB in = {binLen, bin};
    DATA_BLOB out = {0};
    if (!CryptProtectData(&in, L"AutoLAN", NULL, NULL, NULL, CRYPTPROTECT_UI_FORBIDDEN, &out)) {
        printf("{\"ok\":false}\n");
        free(bin);
        return 1;
    }
    DWORD b64Len = 0;
    CryptBinaryToStringA(out.pbData, out.cbData, CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, NULL, &b64Len);
    char *b64out = (char *)malloc(b64Len + 1);
    CryptBinaryToStringA(out.pbData, out.cbData, CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, b64out, &b64Len);
    printf("{\"ok\":true,\"data\":\"%s\"}\n", b64out);
    LocalFree(out.pbData);
    free(b64out);
    free(bin);
    return 0;
}

static int cmd_dpapi_unprotect(const char *b64) {
    DWORD binLen = 0;
    CryptStringToBinaryA(b64, 0, CRYPT_STRING_BASE64, NULL, &binLen, NULL, NULL);
    BYTE *bin = (BYTE *)malloc(binLen + 1);
    CryptStringToBinaryA(b64, 0, CRYPT_STRING_BASE64, bin, &binLen, NULL, NULL);
    DATA_BLOB in = {binLen, bin};
    DATA_BLOB out = {0};
    if (!CryptUnprotectData(&in, NULL, NULL, NULL, NULL, CRYPTPROTECT_UI_FORBIDDEN, &out)) {
        printf("{\"ok\":false}\n");
        free(bin);
        return 1;
    }
    DWORD b64Len = 0;
    CryptBinaryToStringA(out.pbData, out.cbData, CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, NULL, &b64Len);
    char *b64out = (char *)malloc(b64Len + 1);
    CryptBinaryToStringA(out.pbData, out.cbData, CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, b64out, &b64Len);
    printf("{\"ok\":true,\"data\":\"%s\"}\n", b64out);
    LocalFree(out.pbData);
    free(b64out);
    free(bin);
    return 0;
}

/* ------------------------------------------------------------------ */
/* Wintun adapter host                                                 */
/* ------------------------------------------------------------------ */
typedef void *WINTUN_ADAPTER_HANDLE;
typedef WINTUN_ADAPTER_HANDLE (WINAPI *WintunCreateAdapter_t)(const WCHAR *, const WCHAR *, const GUID *);
typedef WINTUN_ADAPTER_HANDLE (WINAPI *WintunOpenAdapter_t)(const WCHAR *);
typedef void (WINAPI *WintunCloseAdapter_t)(WINTUN_ADAPTER_HANDLE);
typedef void (WINAPI *WintunGetAdapterLUID_t)(WINTUN_ADAPTER_HANDLE, NET_LUID *);
typedef WINTUN_ADAPTER_HANDLE (WINAPI *WintunGetRunningDriverVersion_t)(void);
typedef void (WINAPI *WintunSetLogger_t)(void *);

static HMODULE load_wintun(const char *overridePath8) {
    WCHAR path[MAX_PATH];
    if (overridePath8 && overridePath8[0]) {
        MultiByteToWideChar(CP_UTF8, 0, overridePath8, -1, path, MAX_PATH - 1);
    } else {
        GetModuleFileNameW(NULL, path, MAX_PATH);
        WCHAR *slash = wcsrchr(path, L'\\');
        if (slash) *slash = 0;
        _snwprintf(path + wcslen(path), MAX_PATH - wcslen(path) - 1, L"\\wintun.dll");
    }
    path[MAX_PATH - 1] = 0;
    return LoadLibraryW(path);
}

static BOOL add_adapter_ip(NET_LUID luid, const char *ip, int prefix) {
    MIB_UNICASTIPADDRESS_ROW row;
    InitializeUnicastIpAddressEntry(&row);
    row.InterfaceLuid = luid;
    row.Address.si_family = AF_INET;
    inet_pton(AF_INET, ip, &row.Address.Ipv4.sin_addr);
    row.OnLinkPrefixLength = (UINT8)prefix;
    row.DadState = IpDadStatePreferred;
    DWORD rc = CreateUnicastIpAddressEntry(&row);
    return rc == NO_ERROR || rc == ERROR_OBJECT_ALREADY_EXISTS || rc == 5010;
}

static int cmd_adapter_host(int argc, char **argv) {
    /* adapter-host <name> <ip> <prefix> [--create] */
    if (argc < 6) { printf("{\"ok\":false,\"error\":\"args\"}\n"); return 1; }
    WCHAR name[256], ip8[64];
    MultiByteToWideChar(CP_UTF8, 0, argv[2], -1, name, 255);
    MultiByteToWideChar(CP_UTF8, 0, argv[3], -1, ip8, 63);
    int prefix = atoi(argv[4]);
    HMODULE w = load_wintun(argc > 5 ? argv[5] : "");
    if (!w) { printf("{\"ok\":false,\"error\":\"wintun-missing\"}\n"); return 1; }
    WintunCreateAdapter_t create = (WintunCreateAdapter_t)(void *)GetProcAddress(w, "WintunCreateAdapter");
    WintunOpenAdapter_t open = (WintunOpenAdapter_t)(void *)GetProcAddress(w, "WintunOpenAdapter");
    WintunCloseAdapter_t close = (WintunCloseAdapter_t)(void *)GetProcAddress(w, "WintunCloseAdapter");
    WintunGetAdapterLUID_t getLuid = (WintunGetAdapterLUID_t)(void *)GetProcAddress(w, "WintunGetAdapterLUID");
    if (!create || !close || !getLuid) { printf("{\"ok\":false,\"error\":\"wintun-api\"}\n"); return 1; }

    WINTUN_ADAPTER_HANDLE h = create ? create(name, L"Infinity AutoLAN", NULL) : NULL;
    if (!h && open) h = open(name);
    if (!h) { printf("{\"ok\":false,\"error\":\"create\",\"gle\":%lu}\n", (unsigned long)GetLastError()); return 1; }
    NET_LUID luid;
    memset(&luid, 0, sizeof(luid));
    getLuid(h, &luid);
    add_adapter_ip(luid, argv[3], prefix);

    {
        ULONG sz = 32 * 1024;
        IP_ADAPTER_ADDRESSES *aa = (IP_ADAPTER_ADDRESSES *)malloc(sz);
        DWORD ifidx = 0;
        if (aa) {
            if (GetAdaptersAddresses(AF_UNSPEC, 0, NULL, aa, &sz) == NO_ERROR) {
                for (IP_ADAPTER_ADDRESSES *p = aa; p; p = p->Next) {
                    if (_wcsicmp(p->FriendlyName, name) == 0) { ifidx = p->IfIndex; break; }
                }
            }
            free(aa);
        }
        printf("{\"ok\":true,\"name\":\"%s\",\"ifIndex\":%lu}\n", argv[2], (unsigned long)ifidx);
        fflush(stdout);
    }

    /* keep the adapter alive; serve control pipe */
    DWORD pid = GetCurrentProcessId();
    char pipeName[128];
    _snprintf(pipeName, sizeof(pipeName), "\\\\.\\pipe\\InfinityAutoLAN_Adapter_%lu", (unsigned long)pid);
    HANDLE pipe = CreateNamedPipeA(pipeName, PIPE_ACCESS_DUPLEX, PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT, 1, 4096, 4096, 0, NULL);
    printf("{\"pipe\":\"%s\"}\n", pipeName);
    fflush(stdout);
    if (pipe != INVALID_HANDLE_VALUE) {
        for (;;) {
            if (!ConnectNamedPipe(pipe, NULL) && GetLastError() != ERROR_PIPE_CONNECTED) break;
            char buf[1024];
            DWORD got = 0;
            if (ReadFile(pipe, buf, sizeof(buf) - 1, &got, NULL) && got > 0) {
                buf[got] = 0;
                while (got > 0 && (buf[got - 1] == '\n' || buf[got - 1] == '\r')) buf[--got] = 0;
                if (strcmp(buf, "quit") == 0) { const char *r = "bye\n"; DWORD wr; WriteFile(pipe, r, (DWORD)strlen(r), &wr, NULL); DisconnectNamedPipe(pipe); break; }
                else if (strcmp(buf, "ping") == 0) { const char *r = "pong\n"; DWORD wr; WriteFile(pipe, r, (DWORD)strlen(r), &wr, NULL); }
                else { const char *r = "ok\n"; DWORD wr; WriteFile(pipe, r, (DWORD)strlen(r), &wr, NULL); }
            }
            DisconnectNamedPipe(pipe);
        }
        CloseHandle(pipe);
    } else {
        /* no pipe: just keep alive */
        Sleep(INFINITE);
    }
    close(h);
    return 0;
}

static int cmd_adapter_check(int argc, char **argv) {
    if (argc < 3) { printf("{\"ok\":false,\"error\":\"args\"}\n"); return 1; }
    WCHAR name[256];
    MultiByteToWideChar(CP_UTF8, 0, argv[2], -1, name, 255);
    HMODULE w = load_wintun(argc > 3 ? argv[3] : "");
    if (!w) { printf("{\"ok\":false,\"exists\":false,\"error\":\"wintun-missing\"}\n"); return 1; }
    WintunOpenAdapter_t open = (WintunOpenAdapter_t)(void *)GetProcAddress(w, "WintunOpenAdapter");
    WintunCloseAdapter_t close = (WintunCloseAdapter_t)(void *)GetProcAddress(w, "WintunCloseAdapter");
    if (!open || !close) { printf("{\"ok\":false,\"exists\":false,\"error\":\"wintun-api\"}\n"); return 1; }
    WINTUN_ADAPTER_HANDLE h = open(name);
    if (!h) { printf("{\"ok\":true,\"exists\":false}\n"); return 0; }
    close(h);
    printf("{\"ok\":true,\"exists\":true}\n");
    return 0;
}

static int cmd_adapter_remove(int argc, char **argv) {
    if (argc < 3) { printf("{\"ok\":false,\"error\":\"args\"}\n"); return 1; }
    WCHAR name[256];
    MultiByteToWideChar(CP_UTF8, 0, argv[2], -1, name, 255);
    HMODULE w = load_wintun(argc > 3 ? argv[3] : "");
    if (!w) { printf("{\"ok\":false,\"error\":\"wintun-missing\"}\n"); return 1; }
    WintunOpenAdapter_t open = (WintunOpenAdapter_t)(void *)GetProcAddress(w, "WintunOpenAdapter");
    WintunCloseAdapter_t close = (WintunCloseAdapter_t)(void *)GetProcAddress(w, "WintunCloseAdapter");
    if (!open || !close) { printf("{\"ok\":false,\"error\":\"wintun-api\"}\n"); return 1; }
    WINTUN_ADAPTER_HANDLE h = open(name);
    if (!h) { printf("{\"ok\":true,\"existed\":false}\n"); return 0; }
    close(h);
    printf("{\"ok\":true,\"existed\":true}\n");
    return 0;
}

/* ------------------------------------------------------------------ */
/* WinDivert driver install                                            */
/* ------------------------------------------------------------------ */
static void fix_driver_service(const char *driverDllPath8);
static int cmd_driver_install(int argc, char **argv) {
    WCHAR dll[MAX_PATH];
    if (argc > 2) {
        MultiByteToWideChar(CP_UTF8, 0, argv[2], -1, dll, MAX_PATH - 1);
    } else {
        GetModuleFileNameW(NULL, dll, MAX_PATH);
        WCHAR *slash = wcsrchr(dll, L'\\');
        if (slash) *slash = 0;
        _snwprintf(dll + wcslen(dll), MAX_PATH - wcslen(dll) - 1, L"\\WinDivert.dll");
    }
    dll[MAX_PATH - 1] = 0;
    HMODULE wd = LoadLibraryW(dll);
    if (!wd) { printf("{\"ok\":false,\"error\":\"dll\",\"gle\":%lu}\n", (unsigned long)GetLastError()); return 1; }
    typedef HANDLE (WINAPI *WinDivertOpen_t)(const char *, int, short, UINT64);
    WinDivertOpen_t wo = (WinDivertOpen_t)(void *)GetProcAddress(wd, "WinDivertOpen");
    typedef BOOL (WINAPI *WinDivertClose_t)(HANDLE);
    WinDivertClose_t wc = (WinDivertClose_t)(void *)GetProcAddress(wd, "WinDivertClose");
    if (!wo || !wc) { printf("{\"ok\":false,\"error\":\"api\"}\n"); return 1; }
    if (argc > 2) fix_driver_service(argv[2]);
    HANDLE h = wo("false", 0, 0, 0);
    if (h == INVALID_HANDLE_VALUE) {
        printf("{\"ok\":false,\"error\":\"open\",\"gle\":%lu}\n", (unsigned long)GetLastError());
        return 1;
    }
    wc(h);
    printf("{\"ok\":true}\n");
    return 0;
}

static int cmd_driver_uninstall(void) {
    int rc = _wsystem(L"sc stop WinDivert >nul 2>nul & sc delete WinDivert >nul 2>nul & sc stop WinDivert1.4 >nul 2>nul & sc delete WinDivert1.4 >nul 2>nul");
    (void)rc;
    printf("{\"ok\":true}\n");
    return 0;
}


/* ------------------------------------------------------------------ */
/* UAC elevation                                                       */
/* ------------------------------------------------------------------ */
static int cmd_elevate(int argc, char **argv) {
    if (argc < 3) { printf("{\"ok\":false,\"error\":\"args\"}\n"); return 1; }
    WCHAR exe[MAX_PATH];
    MultiByteToWideChar(CP_UTF8, 0, argv[2], -1, exe, MAX_PATH - 1);
    exe[MAX_PATH - 1] = 0;
    WCHAR params[4096];
    params[0] = 0;
    if (argc > 3) { MultiByteToWideChar(CP_UTF8, 0, argv[3], -1, params, 4095); params[4095] = 0; }
    SHELLEXECUTEINFOW sei;
    memset(&sei, 0, sizeof(sei));
    sei.cbSize = sizeof(sei);
    sei.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_FLAG_NO_UI;
    sei.lpVerb = L"runas";
    sei.lpFile = exe;
    sei.lpParameters = params[0] ? params : NULL;
    sei.nShow = SW_SHOWNORMAL;
    BOOL ok = ShellExecuteExW(&sei);
    DWORD err = ok ? 0 : GetLastError();
    printf("{\"ok\":%s,\"error\":%lu}\n", ok ? "true" : "false", (unsigned long)err);
    return ok ? 0 : 1;
}

/* ------------------------------------------------------------------ */
/* TUN NAT engine (Wintun + WinDivert)                                 */
/* ------------------------------------------------------------------ */
typedef void *WINTUN_SESSION_HANDLE;
typedef WINTUN_SESSION_HANDLE (WINAPI *WintunStartSession_t)(WINTUN_ADAPTER_HANDLE, DWORD);
typedef void (WINAPI *WintunEndSession_t)(WINTUN_SESSION_HANDLE);
typedef HANDLE (WINAPI *WintunGetReadWaitEvent_t)(WINTUN_SESSION_HANDLE);
typedef BYTE *(WINAPI *WintunReceivePacket_t)(WINTUN_SESSION_HANDLE, UINT32 *);
typedef void (WINAPI *WintunReleaseReceivePacket_t)(WINTUN_SESSION_HANDLE, const BYTE *);
typedef BYTE *(WINAPI *WintunAllocateSendPacket_t)(WINTUN_SESSION_HANDLE, UINT32);
typedef void (WINAPI *WintunSendPacket_t)(WINTUN_SESSION_HANDLE, const BYTE *);

typedef struct { UINT32 IfIdx; UINT32 SubIfIdx; } WD_NETWORK;
typedef struct {
    INT64 Timestamp;
    UINT32 Layer:8; UINT32 Event:8; UINT32 Sniffed:1; UINT32 Outbound:1; UINT32 Loopback:1;
    UINT32 Impostor:1; UINT32 IPv6:1; UINT32 IPChecksum:1; UINT32 TCPChecksum:1; UINT32 UDPChecksum:1;
    UINT32 Reserved1:8; UINT32 Reserved2;
    union { WD_NETWORK Network; UINT8 Reserved3[64]; };
} WD_ADDRESS;

typedef HANDLE (WINAPI *WinDivertOpen_t)(const char *, int, short, UINT64);
typedef BOOL (WINAPI *WinDivertRecv_t)(HANDLE, void *, UINT, UINT *, WD_ADDRESS *);
typedef BOOL (WINAPI *WinDivertSend_t)(HANDLE, const void *, UINT, UINT *, const WD_ADDRESS *);
typedef BOOL (WINAPI *WinDivertShutdown_t)(HANDLE, int);
typedef BOOL (WINAPI *WinDivertClose_t)(HANDLE);

#define NAT_MAX 4096
#define NAT_PORT_MIN 48000
#define NAT_PORT_MAX 49000

typedef struct {
    int used;
    UINT8 proto;
    UINT32 clientIp;
    UINT16 clientPort;
    UINT32 remoteIp;
    UINT16 remotePort;
    UINT16 natPort;
    UINT32 egressIp;
    UINT32 egressIf;
    UINT64 lastSeen;
    DWORD pid;
} NatEntry;

typedef struct { DWORD pid; UINT32 ip; UINT32 ifIdx; } PidEgress;

static NatEntry g_nat[NAT_MAX];
static CRITICAL_SECTION g_natLock;
static PidEgress g_pidEgress[512];
static int g_pidEgressN = 0;
static int g_haveDefault = 0;
static UINT32 g_defIp = 0, g_defIf = 0;
static UINT32 g_portCursor = 0;
static volatile LONG g_engineStop = 0;
static HANDLE g_wdRecv = INVALID_HANDLE_VALUE, g_wdSend = INVALID_HANDLE_VALUE;
static WINTUN_SESSION_HANDLE g_session = NULL;
static WintunAllocateSendPacket_t fnAlloc = NULL;
static WintunSendPacket_t fnSend = NULL;
static WinDivertSend_t fnWDSend = NULL;
static WinDivertRecv_t fnWDRecv = NULL;
static WinDivertShutdown_t fnWDShutdown = NULL;
static WinDivertClose_t fnWDClose = NULL;
static UINT32 g_tunIf = 0;
static UINT32 g_tunIpNet = 0;
static volatile LONG g_statTx = 0, g_statRx = 0, g_statDrop = 0, g_statNoEgress = 0;
static volatile LONG g_statFlows = 0;
static volatile LONG g_dbgOut = 0, g_dbgIn = 0;
static int g_tunDebug = 0;

static UINT64 now_ms(void) {
    FILETIME ft;
    GetSystemTimeAsFileTime(&ft);
    ULARGE_INTEGER li;
    li.LowPart = ft.dwLowDateTime;
    li.HighPart = ft.dwHighDateTime;
    return (UINT64)((li.QuadPart - 116444736000000000ULL) / 10000ULL);
}

static UINT32 csum_part(UINT32 sum, const BYTE *p, int len) {
    while (len > 1) { sum += ((UINT32)p[0] << 8) | p[1]; p += 2; len -= 2; }
    if (len == 1) sum += ((UINT32)p[0] << 8);
    return sum;
}
static UINT16 csum_fin(UINT32 sum) {
    while (sum >> 16) sum = (sum & 0xFFFF) + (sum >> 16);
    return (UINT16)(~sum & 0xFFFF);
}
static void fix_ip_checksum(BYTE *pkt) {
    int ihl = (pkt[0] & 0x0f) * 4;
    if (ihl < 20 || ihl > 60) return;
    pkt[10] = 0; pkt[11] = 0;
    UINT16 c = htons(csum_fin(csum_part(0, pkt, ihl)));
    memcpy(pkt + 10, &c, 2);
}
static void fix_l4_checksum(BYTE *pkt) {
    int ihl = (pkt[0] & 0x0f) * 4;
    UINT16 tot = (UINT16)((pkt[2] << 8) | pkt[3]);
    UINT8 proto = pkt[9];
    int segLen = (int)tot - ihl;
    if (segLen < 8) return;
    BYTE *seg = pkt + ihl;
    UINT16 old = 0;
    if (proto == 6) {
        old = (UINT16)((seg[16] << 8) | seg[17]);
        seg[16] = 0; seg[17] = 0;
    } else if (proto == 17) {
        old = (UINT16)((seg[6] << 8) | seg[7]);
        if (old == 0) return;
        seg[6] = 0; seg[7] = 0;
    } else return;
    UINT32 sum = 0;
    sum = csum_part(sum, pkt + 12, 8);
    sum += proto;
    sum += (UINT32)segLen;
    sum = csum_part(sum, seg, segLen);
    UINT16 c = htons(csum_fin(sum));
    if (proto == 6) memcpy(seg + 16, &c, 2);
    else memcpy(seg + 6, &c, 2);
}

static BOOL iface_ipv4(DWORD ifIndex, UINT32 *ipOut) {
    ULONG size = 32 * 1024;
    IP_ADAPTER_ADDRESSES *aa = (IP_ADAPTER_ADDRESSES *)malloc(size);
    BOOL found = FALSE;
    if (!aa) return FALSE;
    if (GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER, NULL, aa, &size) == NO_ERROR) {
        for (IP_ADAPTER_ADDRESSES *p = aa; p; p = p->Next) {
            if (p->IfIndex != ifIndex) continue;
            for (IP_ADAPTER_UNICAST_ADDRESS *u = p->FirstUnicastAddress; u; u = u->Next) {
                if (u->Address.lpSockaddr && u->Address.lpSockaddr->sa_family == AF_INET) {
                    struct sockaddr_in *sin = (struct sockaddr_in *)u->Address.lpSockaddr;
                    *ipOut = sin->sin_addr.s_addr;
                    found = TRUE;
                    break;
                }
            }
            break;
        }
    }
    free(aa);
    return found;
}

static BOOL pick_egress(UINT32 remoteNet, UINT32 *ipOut, UINT32 *ifOut) {
    struct sockaddr_in sa;
    memset(&sa, 0, sizeof(sa));
    sa.sin_family = AF_INET;
    sa.sin_addr.s_addr = remoteNet;
    DWORD bestIf = 0;
    if (GetBestInterfaceEx((struct sockaddr *)&sa, &bestIf) == NO_ERROR && bestIf && bestIf != g_tunIf) {
        UINT32 ip = 0;
        if (iface_ipv4(bestIf, &ip)) { *ipOut = ip; *ifOut = bestIf; return TRUE; }
    }
    /* fallback: lowest-metric connected non-TUN adapter with an IPv4 address */
    ULONG size = 32 * 1024;
    IP_ADAPTER_ADDRESSES *aa = (IP_ADAPTER_ADDRESSES *)malloc(size);
    if (!aa) return FALSE;
    BOOL found = FALSE;
    DWORD bestMetric = 0xFFFFFFFFu;
    if (GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER, NULL, aa, &size) == NO_ERROR) {
        for (IP_ADAPTER_ADDRESSES *p = aa; p; p = p->Next) {
            if (p->IfIndex == g_tunIf) continue;
            if (p->OperStatus != IfOperStatusUp) continue;
            UINT32 ip = 0;
            for (IP_ADAPTER_UNICAST_ADDRESS *u = p->FirstUnicastAddress; u; u = u->Next) {
                if (u->Address.lpSockaddr && u->Address.lpSockaddr->sa_family == AF_INET) {
                    struct sockaddr_in *sin = (struct sockaddr_in *)u->Address.lpSockaddr;
                    if ((sin->sin_addr.s_addr & 0xFF) == 169) continue; /* APIPA */
                    ip = sin->sin_addr.s_addr;
                    break;
                }
            }
            if (!ip) continue;
            MIB_IPINTERFACE_ROW row;
            memset(&row, 0, sizeof(row));
            row.Family = AF_INET;
            row.InterfaceIndex = p->IfIndex;
            DWORD metric = 100;
            if (GetIpInterfaceEntry(&row) == NO_ERROR) metric = row.Metric;
            if (!found || metric < bestMetric) {
                found = TRUE;
                bestMetric = metric;
                *ipOut = ip;
                *ifOut = p->IfIndex;
            }
        }
    }
    free(aa);
    return found;
}

static DWORD pid_by_port(UINT8 proto, UINT16 portNet, UINT32 clientIpNet) {
    DWORD pid = 0;
    if (proto == 6) {
        DWORD sz = 0;
        GetExtendedTcpTable(NULL, &sz, FALSE, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0);
        DWORD len = sz + 8192;
        MIB_TCPTABLE_OWNER_PID *t = (MIB_TCPTABLE_OWNER_PID *)malloc(len);
        if (t && GetExtendedTcpTable(t, &len, FALSE, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0) == NO_ERROR) {
            for (DWORD i = 0; i < t->dwNumEntries; i++) {
                MIB_TCPROW_OWNER_PID *r = &t->table[i];
                if ((UINT16)r->dwLocalPort == portNet && r->dwLocalAddr == clientIpNet) { pid = r->dwOwningPid; break; }
            }
        }
        free(t);
    } else if (proto == 17) {
        DWORD sz = 0;
        GetExtendedUdpTable(NULL, &sz, FALSE, AF_INET, UDP_TABLE_OWNER_PID, 0);
        DWORD len = sz + 8192;
        MIB_UDPTABLE_OWNER_PID *t = (MIB_UDPTABLE_OWNER_PID *)malloc(len);
        if (t && GetExtendedUdpTable(t, &len, FALSE, AF_INET, UDP_TABLE_OWNER_PID, 0) == NO_ERROR) {
            for (DWORD i = 0; i < t->dwNumEntries; i++) {
                MIB_UDPROW_OWNER_PID *r = &t->table[i];
                if ((UINT16)r->dwLocalPort == portNet && r->dwLocalAddr == clientIpNet) { pid = r->dwOwningPid; break; }
            }
        }
        free(t);
    }
    return pid;
}

static BOOL resolve_egress(DWORD pid, UINT32 remoteNet, UINT32 *ipOut, UINT32 *ifOut) {
    for (int i = 0; i < g_pidEgressN; i++) {
        if (g_pidEgress[i].pid == pid && pid != 0) {
            *ipOut = g_pidEgress[i].ip;
            *ifOut = g_pidEgress[i].ifIdx;
            return TRUE;
        }
    }
    if (g_haveDefault) { *ipOut = g_defIp; *ifOut = g_defIf; return TRUE; }
    return pick_egress(remoteNet, ipOut, ifOut);
}

static void nat_expire(UINT64 now) {
    for (int i = 0; i < NAT_MAX; i++) {
        NatEntry *e = &g_nat[i];
        if (!e->used) continue;
        UINT64 idle = now - e->lastSeen;
        UINT64 ttl = e->proto == 6 ? 240000ULL : 60000ULL;
        if (idle > ttl) { e->used = 0; g_statFlows--; }
    }
}

static NatEntry *nat_find_out(UINT8 proto, UINT16 clientPort, UINT32 remoteIp, UINT16 remotePort) {
    for (int i = 0; i < NAT_MAX; i++) {
        NatEntry *e = &g_nat[i];
        if (!e->used) continue;
        if (e->proto == proto && e->clientPort == clientPort && e->remoteIp == remoteIp && e->remotePort == remotePort) return e;
    }
    return NULL;
}

static NatEntry *nat_find_in(UINT8 proto, UINT16 natPort, UINT32 remoteIp, UINT16 remotePort) {
    for (int i = 0; i < NAT_MAX; i++) {
        NatEntry *e = &g_nat[i];
        if (!e->used) continue;
        if (e->proto == proto && e->natPort == natPort && e->remoteIp == remoteIp && e->remotePort == remotePort) return e;
    }
    return NULL;
}

static NatEntry *nat_create(UINT8 proto, UINT32 clientIp, UINT16 clientPort, UINT32 remoteIp, UINT16 remotePort) {
    int slot = -1;
    for (int i = 0; i < NAT_MAX; i++) if (!g_nat[i].used) { slot = i; break; }
    if (slot < 0) { nat_expire(now_ms()); for (int i = 0; i < NAT_MAX; i++) if (!g_nat[i].used) { slot = i; break; } }
    if (slot < 0) return NULL;
    UINT16 port = 0;
    for (int tries = 0; tries < (NAT_PORT_MAX - NAT_PORT_MIN); tries++) {
        UINT16 cand = (UINT16)(NAT_PORT_MIN + (g_portCursor++ % (UINT32)(NAT_PORT_MAX - NAT_PORT_MIN)));
        UINT16 candNet = htons(cand);
        int busy = 0;
        for (int i = 0; i < NAT_MAX; i++) {
            if (g_nat[i].used && g_nat[i].natPort == candNet && g_nat[i].proto == proto) { busy = 1; break; }
        }
        if (!busy) { port = cand; break; }
    }
    if (!port) return NULL;
    DWORD pid = pid_by_port(proto, clientPort, clientIp);
    UINT32 eip = 0, eif = 0;
    if (!resolve_egress(pid, remoteIp, &eip, &eif)) { g_statNoEgress++; return NULL; }
    NatEntry *e = &g_nat[slot];
    memset(e, 0, sizeof(*e));
    e->used = 1;
    e->proto = proto;
    e->clientIp = clientIp;
    e->clientPort = clientPort;
    e->remoteIp = remoteIp;
    e->remotePort = remotePort;
    e->natPort = htons(port);
    e->egressIp = eip;
    e->egressIf = eif;
    e->lastSeen = now_ms();
    e->pid = pid;
    g_statFlows++;
    return e;
}

static void process_tun_packet(BYTE *pkt, UINT32 len) {
    if (len < 20) { g_statDrop++; return; }
    if ((pkt[0] >> 4) != 4) { g_statDrop++; return; }
    UINT32 ihl = (UINT32)(pkt[0] & 0x0f) * 4;
    if (ihl < 20 || ihl + 8 > len) { g_statDrop++; return; }
    UINT32 tot = ((UINT32)pkt[2] << 8) | pkt[3];
    if (tot < ihl + 8 || tot > len) { g_statDrop++; return; }
    UINT8 proto = pkt[9];
    if (proto != 6 && proto != 17) { g_statDrop++; return; }
    UINT32 src, dst;
    memcpy(&src, pkt + 12, 4);
    memcpy(&dst, pkt + 16, 4);
    UINT16 sport, dport;
    memcpy(&sport, pkt + ihl, 2);
    memcpy(&dport, pkt + ihl + 2, 2);
    if (sport == 0 || dport == 0) { g_statDrop++; return; }
    {
        UINT32 dhost = ntohl(dst);
        if ((dhost >> 24) >= 224) { g_statDrop++; return; }                      /* multicast / broadcast */
        if ((dhost >> 8) == (ntohl(g_tunIpNet) >> 8)) { g_statDrop++; return; }  /* TUN subnet */
    }

    EnterCriticalSection(&g_natLock);
    NatEntry *e = nat_find_out(proto, sport, dst, dport);
    if (!e) e = nat_create(proto, src, sport, dst, dport);
    if (!e) { LeaveCriticalSection(&g_natLock); g_statDrop++; return; }
    UINT32 egressIp = e->egressIp, egressIf = e->egressIf;
    UINT16 natPort = e->natPort;
    e->lastSeen = now_ms();
    LeaveCriticalSection(&g_natLock);

    BYTE ttl = pkt[8];
    if (ttl <= 1) { g_statDrop++; return; }
    pkt[8] = (BYTE)(ttl - 1);
    memcpy(pkt + 12, &egressIp, 4);
    memcpy(pkt + ihl, &natPort, 2);
    fix_ip_checksum(pkt);
    fix_l4_checksum(pkt);

    WD_ADDRESS addr;
    memset(&addr, 0, sizeof(addr));
    addr.Outbound = 1;
    addr.Layer = 0;
    addr.Network.IfIdx = egressIf;
    addr.Network.SubIfIdx = 0;
    UINT sent = 0;
    BOOL sok = fnWDSend(g_wdSend, pkt, tot, &sent, &addr);
    if (sok) g_statTx++;
    else g_statDrop++;
    if (g_tunDebug && InterlockedIncrement(&g_dbgOut) <= 40) {
        struct in_addr sa, da, ea;
        sa.s_addr = src; da.s_addr = dst; ea.s_addr = egressIp;
        char s1[32], s2[32], s3[32];
        inet_ntop(AF_INET, &sa, s1, sizeof(s1));
        inet_ntop(AF_INET, &da, s2, sizeof(s2));
        inet_ntop(AF_INET, &ea, s3, sizeof(s3));
        printf("{\"dbg\":\"out\",\"p\":%d,\"src\":\"%s:%u\",\"dst\":\"%s:%u\",\"egress\":\"%s\",\"if\":%lu,\"ok\":%s,\"gle\":%lu}\n",
               (int)proto, s1, (unsigned)ntohs(sport), s2, (unsigned)ntohs(dport), s3, (unsigned long)egressIf, sok ? "true" : "false", (unsigned long)GetLastError());
        fflush(stdout);
    }
}

static void process_wd_packet(BYTE *pkt, UINT len, WD_ADDRESS *addr) {
    if (g_tunDebug && InterlockedIncrement(&g_dbgIn) <= 40 && len >= 20 && (pkt[0] >> 4) == 4) {
        UINT32 ihl0 = (UINT32)(pkt[0] & 0x0f) * 4;
        if (ihl0 >= 20 && ihl0 + 4 <= len) {
            struct in_addr a1, a2;
            memcpy(&a1, pkt + 12, 4); memcpy(&a2, pkt + 16, 4);
            char s1[32], s2[32];
            inet_ntop(AF_INET, &a1, s1, sizeof(s1));
            inet_ntop(AF_INET, &a2, s2, sizeof(s2));
            UINT16 p1 = 0, p2 = 0;
            if (pkt[9] == 6 || pkt[9] == 17) { memcpy(&p1, pkt + ihl0, 2); memcpy(&p2, pkt + ihl0 + 2, 2); }
            printf("{\"dbg\":\"in\",\"out\":%d,\"proto\":%u,\"src\":\"%s:%u\",\"dst\":\"%s:%u\",\"if\":%lu}\n",
                   (int)addr->Outbound, (unsigned)pkt[9], s1, (unsigned)ntohs(p1), s2, (unsigned)ntohs(p2), (unsigned long)addr->Network.IfIdx);
            fflush(stdout);
        }
    }
    if (!addr->Outbound && !addr->IPv6 && len >= 20 && (pkt[0] >> 4) == 4) {
        UINT32 ihl = (UINT32)(pkt[0] & 0x0f) * 4;
        UINT32 tot = ((UINT32)pkt[2] << 8) | pkt[3];
        UINT8 proto = pkt[9];
        if (ihl >= 20 && ihl + 8 <= len && tot >= ihl + 8 && tot <= len && (proto == 6 || proto == 17)) {
            UINT32 src, dst;
            memcpy(&src, pkt + 12, 4);
            memcpy(&dst, pkt + 16, 4);
            UINT16 sport, dport;
            memcpy(&sport, pkt + ihl, 2);
            memcpy(&dport, pkt + ihl + 2, 2);
            EnterCriticalSection(&g_natLock);
            NatEntry *e = nat_find_in(proto, dport, src, sport);
            if (e) {
                e->lastSeen = now_ms();
                UINT32 cip = e->clientIp;
                UINT16 cport = e->clientPort;
                LeaveCriticalSection(&g_natLock);
                memcpy(pkt + 16, &cip, 4);
                memcpy(pkt + ihl + 2, &cport, 2);
                fix_ip_checksum(pkt);
                fix_l4_checksum(pkt);
                BYTE *sb = fnAlloc(g_session, tot);
                if (sb) {
                    memcpy(sb, pkt, tot);
                    fnSend(g_session, sb);
                    g_statRx++;
                }
                return;
            }
            LeaveCriticalSection(&g_natLock);
        }
    }
    UINT sent = 0;
    fnWDSend(g_wdRecv, pkt, len, &sent, addr);
}

typedef struct {
    WintunReceivePacket_t recv;
    WintunReleaseReceivePacket_t rel;
    HANDLE readEvent;
} TunReaderCtx;

static DWORD WINAPI tun_reader_main(LPVOID param) {
    TunReaderCtx *ctx = (TunReaderCtx *)param;
    while (!g_engineStop) {
        UINT32 size = 0;
        BYTE *pkt = ctx->recv(g_session, &size);
        if (pkt) {
            process_tun_packet(pkt, size);
            ctx->rel(g_session, pkt);
            continue;
        }
        DWORD err = GetLastError();
        if (err == ERROR_NO_MORE_ITEMS) {
            WaitForSingleObject(ctx->readEvent, 250);
        } else {
            Sleep(5);
        }
    }
    return 0;
}

static DWORD WINAPI wd_reader_main(LPVOID param) {
    (void)param;
    BYTE *buf = (BYTE *)malloc(65536);
    if (!buf) return 0;
    while (!g_engineStop) {
        WD_ADDRESS addr;
        memset(&addr, 0, sizeof(addr));
        UINT len = 0;
        if (!fnWDRecv(g_wdRecv, buf, 65536, &len, &addr)) {
            DWORD err = GetLastError();
            if (err == ERROR_NO_DATA || err == ERROR_INVALID_HANDLE) break;
            Sleep(5);
            continue;
        }
        process_wd_packet(buf, len, &addr);
    }
    free(buf);
    return 0;
}

static DWORD WINAPI expire_thread_main(LPVOID param) {
    (void)param;
    while (!g_engineStop) {
        Sleep(2000);
        EnterCriticalSection(&g_natLock);
        nat_expire(now_ms());
        LeaveCriticalSection(&g_natLock);
    }
    return 0;
}

static void engine_apply_policy_line(char *line) {
    while (*line == ' ' || *line == '\t') line++;
    size_t n = strlen(line);
    while (n > 0 && (line[n - 1] == '\n' || line[n - 1] == '\r' || line[n - 1] == ' ')) line[--n] = 0;
    if (!n) return;
    if (strcmp(line, "clearpids") == 0) {
        EnterCriticalSection(&g_natLock);
        g_pidEgressN = 0;
        LeaveCriticalSection(&g_natLock);
        return;
    }
    if (strncmp(line, "default ", 8) == 0) {
        char ip[64];
        unsigned long ifx = 0;
        if (sscanf(line + 8, "%63s %lu", ip, &ifx) == 2) {
            UINT32 ipNet = 0;
            if (inet_pton(AF_INET, ip, &ipNet) == 1) {
                EnterCriticalSection(&g_natLock);
                g_defIp = ipNet;
                g_defIf = (UINT32)ifx;
                g_haveDefault = 1;
                LeaveCriticalSection(&g_natLock);
            }
        }
        return;
    }
    if (strncmp(line, "pid ", 4) == 0) {
        unsigned long pid = 0, ifx = 0;
        char ip[64];
        if (sscanf(line + 4, "%lu %63s %lu", &pid, ip, &ifx) == 3) {
            UINT32 ipNet = 0;
            if (inet_pton(AF_INET, ip, &ipNet) == 1) {
                EnterCriticalSection(&g_natLock);
                int found = 0;
                for (int i = 0; i < g_pidEgressN; i++) {
                    if (g_pidEgress[i].pid == (DWORD)pid) { g_pidEgress[i].ip = ipNet; g_pidEgress[i].ifIdx = (UINT32)ifx; found = 1; break; }
                }
                if (!found && g_pidEgressN < 512) {
                    g_pidEgress[g_pidEgressN].pid = (DWORD)pid;
                    g_pidEgress[g_pidEgressN].ip = ipNet;
                    g_pidEgress[g_pidEgressN].ifIdx = (UINT32)ifx;
                    g_pidEgressN++;
                }
                LeaveCriticalSection(&g_natLock);
            }
        }
        return;
    }
}

static void fix_driver_service(const char *driverDllPath8) {
    /* WinDivert keeps its service pointing at the old .sys path if files were renamed.
       Remove a stale service so WinDivertOpen re-installs from the current directory. */
    WCHAR dllW[MAX_PATH * 2];
    MultiByteToWideChar(CP_UTF8, 0, driverDllPath8, -1, dllW, MAX_PATH * 2 - 1);
    dllW[MAX_PATH * 2 - 1] = 0;
    WCHAR *slash = wcsrchr(dllW, L'\\');
    if (!slash) return;
    *slash = 0;
    WCHAR expected[MAX_PATH * 2];
    _snwprintf(expected, MAX_PATH * 2 - 1, L"\\??\\%s\\InfinityNet.sys", dllW);
    expected[MAX_PATH * 2 - 1] = 0;
    HKEY hk;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, L"SYSTEM\\CurrentControlSet\\Services\\WinDivert", 0, KEY_READ, &hk) != ERROR_SUCCESS) return;
    WCHAR cur[MAX_PATH * 2];
    memset(cur, 0, sizeof(cur));
    DWORD cb = sizeof(cur) - sizeof(WCHAR), type = 0;
    LONG rc = RegQueryValueExW(hk, L"ImagePath", NULL, &type, (LPBYTE)cur, &cb);
    RegCloseKey(hk);
    if (rc != ERROR_SUCCESS) return;
    if (_wcsicmp(cur, expected) == 0) return;
    WCHAR cmd[MAX_PATH * 4];
    _snwprintf(cmd, MAX_PATH * 4 - 1, L"sc.exe stop WinDivert");
    cmd[MAX_PATH * 4 - 1] = 0;
    run_hidden(cmd);
    _snwprintf(cmd, MAX_PATH * 4 - 1, L"sc.exe delete WinDivert");
    cmd[MAX_PATH * 4 - 1] = 0;
    run_hidden(cmd);
    Sleep(500);
}

static BOOL add_tun_default_route(NET_LUID luid, UINT32 metric, const char *adapterName8) {
    MIB_IPFORWARD_ROW2 row;
    InitializeIpForwardEntry(&row);
    row.InterfaceLuid = luid;
    row.DestinationPrefix.Prefix.si_family = AF_INET;
    row.DestinationPrefix.Prefix.Ipv4.sin_family = AF_INET;
    row.DestinationPrefix.Prefix.Ipv4.sin_addr.s_addr = 0;
    row.DestinationPrefix.PrefixLength = 0;
    row.NextHop.si_family = AF_INET;
    row.NextHop.Ipv4.sin_family = AF_INET;
    row.NextHop.Ipv4.sin_addr.s_addr = 0;
    row.Metric = metric;
    row.Protocol = MIB_IPPROTO_NETMGMT;
    row.Loopback = FALSE;
    row.AutoconfigureAddress = FALSE;
    row.Publish = FALSE;
    row.Immortal = FALSE;
    row.Age = 0;
    DWORD rc = CreateIpForwardEntry2(&row);
    if (rc != NO_ERROR && rc != ERROR_OBJECT_ALREADY_EXISTS) {
        WCHAR cmd[640];
        WCHAR name[256];
        MultiByteToWideChar(CP_UTF8, 0, adapterName8 ? adapterName8 : "Infinity AutoLAN", -1, name, 255);
        name[255] = 0;
        _snwprintf(cmd, 639, L"netsh.exe interface ipv4 add route prefix=0.0.0.0/0 interface=\"%ls\" nexthop=0.0.0.0 metric=%lu store=active", name, (unsigned long)metric);
        cmd[639] = 0;
        if (run_hidden(cmd) == 0) rc = NO_ERROR;
    }
    return rc == NO_ERROR || rc == ERROR_OBJECT_ALREADY_EXISTS;
}

static void del_tun_default_route(NET_LUID luid) {
    MIB_IPFORWARD_ROW2 row;
    InitializeIpForwardEntry(&row);
    row.InterfaceLuid = luid;
    row.DestinationPrefix.Prefix.si_family = AF_INET;
    row.DestinationPrefix.Prefix.Ipv4.sin_family = AF_INET;
    row.DestinationPrefix.Prefix.Ipv4.sin_addr.s_addr = 0;
    row.DestinationPrefix.PrefixLength = 0;
    row.NextHop.si_family = AF_INET;
    row.NextHop.Ipv4.sin_family = AF_INET;
    row.NextHop.Ipv4.sin_addr.s_addr = 0;
    row.Protocol = MIB_IPPROTO_NETMGMT;
    DeleteIpForwardEntry2(&row);
}

static void wait_ipv4_preferred(NET_LUID luid, const char *ip) {
    struct in_addr target;
    if (inet_pton(AF_INET, ip, &target) != 1) return;
    for (int i = 0; i < 40; i++) {
        MIB_UNICASTIPADDRESS_ROW row;
        InitializeUnicastIpAddressEntry(&row);
        row.InterfaceLuid = luid;
        row.Address.si_family = AF_INET;
        row.Address.Ipv4.sin_family = AF_INET;
        row.Address.Ipv4.sin_addr = target;
        if (GetUnicastIpAddressEntry(&row) == NO_ERROR) {
            if (row.DadState == IpDadStatePreferred) return;
            if (row.DadState == IpDadStateDuplicate) return;
        }
        Sleep(100);
    }
}

static int cmd_tun_engine(int argc, char **argv) {
    /* tun-engine <adapterName> <wintunDll> <windivertDll> <ip> <prefix> */
    if (argc < 7) { printf("{\"ok\":false,\"error\":\"args\"}\n"); return 1; }
    WCHAR name[256];
    MultiByteToWideChar(CP_UTF8, 0, argv[2], -1, name, 255);
    const char *ip = argv[5];
    int prefix = atoi(argv[6]);
    UINT32 ipNet = 0;
    if (inet_pton(AF_INET, ip, &ipNet) != 1) { printf("{\"ok\":false,\"error\":\"bad-ip\"}\n"); return 1; }
    g_tunIpNet = ipNet;

    HMODULE w = load_wintun(argv[3]);
    if (!w) { printf("{\"ok\":false,\"error\":\"wintun-missing\"}\n"); return 1; }
    WintunCreateAdapter_t create = (WintunCreateAdapter_t)(void *)GetProcAddress(w, "WintunCreateAdapter");
    WintunOpenAdapter_t open = (WintunOpenAdapter_t)(void *)GetProcAddress(w, "WintunOpenAdapter");
    WintunCloseAdapter_t close = (WintunCloseAdapter_t)(void *)GetProcAddress(w, "WintunCloseAdapter");
    WintunGetAdapterLUID_t getLuid = (WintunGetAdapterLUID_t)(void *)GetProcAddress(w, "WintunGetAdapterLUID");
    WintunStartSession_t startSession = (WintunStartSession_t)(void *)GetProcAddress(w, "WintunStartSession");
    WintunEndSession_t endSession = (WintunEndSession_t)(void *)GetProcAddress(w, "WintunEndSession");
    WintunGetReadWaitEvent_t getEv = (WintunGetReadWaitEvent_t)(void *)GetProcAddress(w, "WintunGetReadWaitEvent");
    WintunReceivePacket_t recvPkt = (WintunReceivePacket_t)(void *)GetProcAddress(w, "WintunReceivePacket");
    WintunReleaseReceivePacket_t relPkt = (WintunReleaseReceivePacket_t)(void *)GetProcAddress(w, "WintunReleaseReceivePacket");
    fnAlloc = (WintunAllocateSendPacket_t)(void *)GetProcAddress(w, "WintunAllocateSendPacket");
    fnSend = (WintunSendPacket_t)(void *)GetProcAddress(w, "WintunSendPacket");
    if (!create || !open || !close || !getLuid || !startSession || !endSession || !getEv || !recvPkt || !relPkt || !fnAlloc || !fnSend) {
        printf("{\"ok\":false,\"error\":\"wintun-api\"}\n");
        return 1;
    }

    WINTUN_ADAPTER_HANDLE adapter = open(name);
    if (!adapter) adapter = create(name, L"Infinity AutoLAN", NULL);
    if (!adapter) { printf("{\"ok\":false,\"error\":\"adapter\",\"gle\":%lu}\n", (unsigned long)GetLastError()); return 1; }
    NET_LUID luid;
    memset(&luid, 0, sizeof(luid));
    getLuid(adapter, &luid);
    add_adapter_ip(luid, ip, prefix);
    wait_ipv4_preferred(luid, ip);
    {
        const char *dbg = getenv("AUTOLAN_TUN_DEBUG");
        g_tunDebug = dbg && dbg[0] == '1';
    }
    BOOL routeOk = add_tun_default_route(luid, 9999, argv[2]);

    /* find ifIndex by name */
    {
        ULONG sz = 32 * 1024;
        IP_ADAPTER_ADDRESSES *aa = (IP_ADAPTER_ADDRESSES *)malloc(sz);
        if (aa) {
            if (GetAdaptersAddresses(AF_UNSPEC, 0, NULL, aa, &sz) == NO_ERROR) {
                for (IP_ADAPTER_ADDRESSES *p = aa; p; p = p->Next) {
                    if (_wcsicmp(p->FriendlyName, name) == 0) { g_tunIf = p->IfIndex; break; }
                }
            }
            free(aa);
        }
    }

    g_session = startSession(adapter, 0x400000);
    if (!g_session) {
        printf("{\"ok\":false,\"error\":\"session\",\"gle\":%lu}\n", (unsigned long)GetLastError());
        close(adapter);
        return 1;
    }

    HMODULE wd = LoadLibraryW(L"InfinityAutoLANDriver.dll");
    if (!wd) {
        WCHAR p8[1024];
        MultiByteToWideChar(CP_UTF8, 0, argv[4], -1, p8, 1023);
        wd = LoadLibraryW(p8);
    }
    if (!wd) { printf("{\"ok\":false,\"error\":\"windivert-missing\"}\n"); endSession(g_session); close(adapter); return 1; }
    fix_driver_service(argv[4]);
    WinDivertOpen_t wdOpen = (WinDivertOpen_t)(void *)GetProcAddress(wd, "WinDivertOpen");
    fnWDRecv = (WinDivertRecv_t)(void *)GetProcAddress(wd, "WinDivertRecv");
    fnWDSend = (WinDivertSend_t)(void *)GetProcAddress(wd, "WinDivertSend");
    fnWDShutdown = (WinDivertShutdown_t)(void *)GetProcAddress(wd, "WinDivertShutdown");
    fnWDClose = (WinDivertClose_t)(void *)GetProcAddress(wd, "WinDivertClose");
    if (!wdOpen || !fnWDRecv || !fnWDSend || !fnWDShutdown || !fnWDClose) {
        printf("{\"ok\":false,\"error\":\"windivert-api\"}\n");
        endSession(g_session); close(adapter);
        return 1;
    }

    char filter[512];
    _snprintf(filter, sizeof(filter) - 1,
        "inbound and ip and ((tcp and tcp.DstPort >= %d and tcp.DstPort <= %d) or (udp and udp.DstPort >= %d and udp.DstPort <= %d))",
        NAT_PORT_MIN, NAT_PORT_MAX, NAT_PORT_MIN, NAT_PORT_MAX);
    filter[sizeof(filter) - 1] = 0;
    g_wdRecv = wdOpen(filter, 0, 0, 0);
    if (g_wdRecv == INVALID_HANDLE_VALUE) {
        printf("{\"ok\":false,\"error\":\"windivert-open\",\"gle\":%lu}\n", (unsigned long)GetLastError());
        endSession(g_session); close(adapter);
        return 1;
    }
    g_wdSend = wdOpen("false", 0, 0, 8 /* WINDIVERT_FLAG_SEND_ONLY */);
    if (g_wdSend == INVALID_HANDLE_VALUE) g_wdSend = g_wdRecv;

    InitializeCriticalSection(&g_natLock);

    printf("{\"ok\":true,\"name\":\"%s\",\"ifIndex\":%lu,\"ip\":\"%s\",\"route\":%s}\n", argv[2], (unsigned long)g_tunIf, ip, routeOk ? "true" : "false");
    fflush(stdout);

    TunReaderCtx ctx;
    ctx.recv = recvPkt;
    ctx.rel = relPkt;
    ctx.readEvent = getEv(g_session);
    HANDLE th1 = CreateThread(NULL, 0, tun_reader_main, &ctx, 0, NULL);
    HANDLE th2 = CreateThread(NULL, 0, wd_reader_main, NULL, 0, NULL);
    HANDLE th3 = CreateThread(NULL, 0, expire_thread_main, NULL, 0, NULL);

    /* control loop on stdin + stats */
    char line[1024];
    DWORD lastStats = GetTickCount();
    for (;;) {
        HANDLE hIn = GetStdHandle(STD_INPUT_HANDLE);
        DWORD avail = 0;
        if (hIn && hIn != INVALID_HANDLE_VALUE) {
            if (PeekNamedPipe(hIn, NULL, 0, NULL, &avail, NULL)) {
                if (avail > 0) {
                    DWORD got = 0;
                    if (ReadFile(hIn, line, sizeof(line) - 1, &got, NULL) && got > 0) {
                        line[got] = 0;
                        char *p = line;
                        while (p && *p) {
                            char *nl = strchr(p, '\n');
                            if (nl) *nl = 0;
                            if (strcmp(p, "quit") == 0) { g_engineStop = 1; break; }
                            engine_apply_policy_line(p);
                            if (!nl) break;
                            p = nl + 1;
                        }
                    } else {
                        g_engineStop = 1;
                    }
                }
            } else {
                /* stdin not a pipe: fall back to blocking read */
                if (fgets(line, sizeof(line), stdin) == NULL) g_engineStop = 1;
                else engine_apply_policy_line(line);
            }
        }
        if (g_engineStop) break;
        DWORD nowTick = GetTickCount();
        if (nowTick - lastStats >= 5000) {
            lastStats = nowTick;
            printf("{\"stats\":{\"tx\":%ld,\"rx\":%ld,\"drop\":%ld,\"flows\":%ld,\"noegress\":%ld}}\n", g_statTx, g_statRx, g_statDrop, g_statFlows, g_statNoEgress);
            fflush(stdout);
        }
        Sleep(30);
    }

    g_engineStop = 1;
    fnWDShutdown(g_wdRecv, 1);
    if (g_wdSend != g_wdRecv) fnWDShutdown(g_wdSend, 1);
    WaitForSingleObject(th1, 1500);
    WaitForSingleObject(th2, 1500);
    WaitForSingleObject(th3, 1500);
    if (g_wdSend != g_wdRecv) fnWDClose(g_wdSend);
    fnWDClose(g_wdRecv);
    endSession(g_session);
    del_tun_default_route(luid);
    close(adapter);
    printf("{\"stopped\":true}\n");
    fflush(stdout);
    return 0;
}

/* ------------------------------------------------------------------ */
/* main                                                                */
/* ------------------------------------------------------------------ */
int main(int argc, char **argv) {
    SetConsoleOutputCP(CP_UTF8);
    if (argc < 2) {
        printf("{\"ok\":false,\"error\":\"no-command\"}\n");
        return 1;
    }
    const char *cmd = argv[1];
    if (strcmp(cmd, "adapters") == 0) { cmd_adapters(); return 0; }
    if (strcmp(cmd, "metric") == 0 && argc >= 5) {
        DWORD idx = (DWORD)strtoul(argv[2], NULL, 10);
        DWORD metric = (DWORD)strtoul(argv[3], NULL, 10);
        BOOL autof = atoi(argv[4]) != 0;
        int fam = (argc > 5 && strcmp(argv[5], "v6") == 0) ? 6 : 4;
        return cmd_metric(idx, metric, autof, fam);
    }
    if (strcmp(cmd, "best") == 0 && argc >= 3) return cmd_best(argv[2]);
    if (strcmp(cmd, "procs") == 0) { cmd_procs(); return 0; }
    if (strcmp(cmd, "inject") == 0) return cmd_inject(argc, argv);
    if (strcmp(cmd, "launch") == 0) return cmd_launch(argc, argv);
    if (strcmp(cmd, "dpapi-protect") == 0 && argc >= 3) return cmd_dpapi_protect(argv[2]);
    if (strcmp(cmd, "dpapi-unprotect") == 0 && argc >= 3) return cmd_dpapi_unprotect(argv[2]);
    if (strcmp(cmd, "adapter-host") == 0) return cmd_adapter_host(argc, argv);
    if (strcmp(cmd, "tun-engine") == 0) return cmd_tun_engine(argc, argv);
    if (strcmp(cmd, "adapter-remove") == 0) return cmd_adapter_remove(argc, argv);
    if (strcmp(cmd, "adapter-check") == 0) return cmd_adapter_check(argc, argv);
    if (strcmp(cmd, "driver-install") == 0) return cmd_driver_install(argc, argv);
    if (strcmp(cmd, "driver-uninstall") == 0) return cmd_driver_uninstall();
    if (strcmp(cmd, "elevate") == 0) return cmd_elevate(argc, argv);
    if (strcmp(cmd, "iselevated") == 0) { printf("{\"ok\":true,\"elevated\":%s}\n", is_elevated() ? "true" : "false"); return 0; }
    printf("{\"ok\":false,\"error\":\"unknown-command\"}\n");
    return 1;
}
