# Infinity AutoLAN

多网络与 VPN 智能自动切换工具（Windows x64）。

## 功能特性

- **实时探测**：按适配器分别解析并探测 `google.com` / `youtube.com`（海外）与 `aliyun.com` / `163.com` / `bilibili.com`（国内），基于 TCP 握手 RTT 计算延迟、抖动、丢包与综合得分。
- **自动切换 + 智能路由**：自动把最快的链路置为系统优先出口（调整 IPv4/IPv6 接口跃点）；检测到 VPN 可正常访问海外目标时优先使用 VPN，否则选择综合最快的链路。支持拖拽排序网络优先级。
- **按进程 / 子进程绑定**：原生 Hook DLL（32/64 位）注入目标进程，拦截 Winsock `connect` / `WSAConnect` / `ConnectEx` / `sendto` / `WSASendTo` / `bind`，将新连接绑定到指定适配器；同时 Hook `CreateProcessW/A` 自动注入子进程。支持指定程序的规则、通配符、自动绑定全部进程、手动启动并绑定。
- **多网络并发**：Wi-Fi / 有线 / VPN 可同时在线，不同进程走不同链路，互不影响；未连接 / 已排除的适配器不参与路由与自动选择。
- **Infinity 账号**：应用内直接登录 / 注册 / 两步验证（Ologin 接口），会话 Cookie 使用 Windows DPAPI 加密保存。
- **Infinity AutoLAN 网络适配器**：基于 Wintun 的 TUN 虚拟网卡（安装包可选组件）。
- **Infinity AutoLAN 网络驱动**：基于 WinDivert 的转发驱动（安装包可选组件）。
- **Infinity AutoLAN TUN 转发引擎**：Wintun 会话收包 + WinDivert NAT 转发；TUN 适配器上自动添加低优先级默认路由（跃点 9999，不影响物理默认出口），按规则/最快链路选择出口，支持按 PID 固定出口、UDP/TCP 流超时回收、进出包校验和重算与调试开关 `AUTOLAN_TUN_DEBUG=1`。在规则/进程绑定中选择 “Infinity AutoLAN（TUN 智能出口）” 即可让该程序流量走 TUN。
- **完备日志**：实时滚动、级别/分类/关键词过滤、暂停、清空、导出、按天滚动归档。
- **全设置可调**：所有设置即时生效并持久化到 `%APPDATA%\Infinity\AutoLAN\settings.json`。
- **UAC**：自动请求管理员权限重启，可选择“始终以管理员身份运行”。

## 目录结构

```
src/main/            Electron 主进程（适配器、探测、切换、注入、Infinity、TUN、日志）
src/preload/         contextBridge API
src/renderer/        界面（HTML/CSS/JS）
src/native/hook.c    进程绑定 Hook DLL（AutoLANHook32/64.dll）
src/native/helper.c  原生助手（适配器枚举、度量切换、进程/连接、注入、UAC、驱动）
resources/native/    编译后的原生组件
resources/drivers/   Infinity AutoLAN 网络适配器 / 驱动文件
installer/           NSIS 安装脚本（引导解压器 + 组件安装器）
```

## 构建

```bash
npm install
npx electron-builder --win --x64          # 产出 dist/win-unpacked 与 dist/AutoLAN.exe
# 原生组件（需要 Zig C 工具链）：
#   zig cc -target x86_64-windows-gnu -O2 -shared -o resources/native/AutoLANHook64.dll src/native/hook.c -lws2_32 -lkernel32
#   zig cc -target x86-windows-gnu    -O2 -shared -o resources/native/AutoLANHook32.dll src/native/hook.c -lws2_32 -lkernel32
#   zig cc -target x86_64-windows-gnu -O2 -o resources/native/autolan-helper.exe src/native/helper.c -liphlpapi -lws2_32 -lpsapi -ladvapi32 -lshell32 -lcrypt32
# 安装包：
#   makensis installer/setup.nsi && makensis installer/bootstrapper.nsi
```

## 说明

- 全局优先切换（接口跃点）需要管理员权限；普通进程的按进程绑定无需管理员权限。
- TUN 适配器组件会创建名为 `Infinity AutoLAN` 的 Wintun 虚拟网卡；TUN 模式需要管理员权限（Wintun + WinDivert），在 设置 → Infinity AutoLAN TUN 适配器 中开启。
- 自带策略路由的 VPN 可能优先于接口跃点，这类场景请用规则把进程绑定到指定适配器。
