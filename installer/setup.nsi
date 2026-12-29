Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"

!ifndef VERSION
  !define VERSION "1.0.0"
!endif

Name "Infinity AutoLAN"
OutFile "..\build\setup_inner.exe"
InstallDir "$PROGRAMFILES64\Infinity\AutoLAN"
InstallDirRegKey HKLM "Software\Infinity\AutoLAN" "InstallDir"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetCompressorDictSize 32
ShowInstDetails show
ShowUninstDetails show

!define MUI_ABORTWARNING
!define MUI_ICON "..\resources\icon.ico"
!define MUI_UNICON "..\resources\icon.ico"
!define MUI_WELCOMEPAGE_TITLE "Infinity AutoLAN ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "多网络与 VPN 智能自动切换工具。$\r$\n$\r$\n安装向导将帮助您选择需要安装的组件（主程序、Infinity AutoLAN 网络适配器、Infinity AutoLAN 网络驱动等）。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "LICENSE.txt"
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\AutoLAN.exe"
!define MUI_FINISHPAGE_RUN_TEXT "立即运行 Infinity AutoLAN"
!define MUI_FINISHPAGE_LINK "访问项目主页 (GitHub)"
!define MUI_FINISHPAGE_LINK_LOCATION "https://github.com/zssx-2026/AutoLAN"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

Var CompFlags

Section "Infinity AutoLAN 主程序" SecMain
  SectionIn RO
  SetShellVarContext all
  DetailPrint "正在停止正在运行的 AutoLAN…"
  nsExec::ExecToLog 'taskkill /F /IM AutoLAN.exe'
  Sleep 400
  SetOutPath "$INSTDIR"
  DetailPrint "正在复制 Infinity AutoLAN 主程序…"
  File /r "..\dist2\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\Infinity AutoLAN"
  CreateShortcut "$SMPROGRAMS\Infinity AutoLAN\Infinity AutoLAN.lnk" "$INSTDIR\AutoLAN.exe" "" "$INSTDIR\AutoLAN.exe" 0
  CreateShortcut "$SMPROGRAMS\Infinity AutoLAN\卸载 Infinity AutoLAN.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\Uninstall.exe" 0
  WriteINIStr "$SMPROGRAMS\Infinity AutoLAN\项目主页.url" "InternetShortcut" "URL" "https://github.com/zssx-2026/AutoLAN"

  WriteRegStr HKLM "Software\Infinity\AutoLAN" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\Infinity\AutoLAN" "Version" "${VERSION}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityAutoLAN" "DisplayName" "Infinity AutoLAN"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityAutoLAN" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityAutoLAN" "Publisher" "Infinity"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityAutoLAN" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityAutoLAN" "DisplayIcon" "$INSTDIR\AutoLAN.exe"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityAutoLAN" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityAutoLAN" "UninstallStringQuiet" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityAutoLAN" "NoModify" 1
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityAutoLAN" "NoRepair" 1
SectionEnd

Section "Infinity AutoLAN 网络适配器（TUN 虚拟网卡）" SecAdapter
  DetailPrint "正在安装 Infinity AutoLAN 网络适配器…"
  ; 通过系统计划任务（SYSTEM 权限）启动适配器宿主进程，保持 “Infinity AutoLAN” TUN 网卡在线
  nsExec::ExecToLog 'schtasks.exe /Create /TN "Infinity AutoLAN Adapter" /TR "$\"$INSTDIR\resources\native\autolan-helper.exe$\" adapter-host $\"Infinity AutoLAN$\" 10.77.0.1 24 $\"$INSTDIR\resources\drivers\InfinityAutoLANAdapter.dll$\"" /SC ONSTART /RU SYSTEM /RL HIGHEST /F'
  nsExec::ExecToLog 'schtasks.exe /Run /TN "Infinity AutoLAN Adapter"'
  Sleep 1200
  nsExec::ExecToLog '"$INSTDIR\resources\native\autolan-helper.exe" adapter-check "Infinity AutoLAN" "$INSTDIR\resources\drivers\InfinityAutoLANAdapter.dll"'
SectionEnd

Section "Infinity AutoLAN 网络驱动（WinDivert 转发驱动）" SecDriver
  DetailPrint "正在安装 Infinity AutoLAN 网络驱动…"
  nsExec::ExecToLog '"$INSTDIR\resources\native\autolan-helper.exe" driver-install "$INSTDIR\resources\drivers\InfinityAutoLANDriver.dll"'
SectionEnd

Section "桌面快捷方式" SecDesktop
  SetShellVarContext all
  CreateShortcut "$DESKTOP\Infinity AutoLAN.lnk" "$INSTDIR\AutoLAN.exe" "" "$INSTDIR\AutoLAN.exe" 0
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMain} "Infinity AutoLAN 主程序（必需）：网络探测、自动切换、按进程绑定、Infinity 账号、日志与设置。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecAdapter} "Infinity AutoLAN 网络适配器：基于 Wintun 的 TUN 虚拟网卡，在 Windows 网络连接中显示为 “Infinity AutoLAN”。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDriver} "Infinity AutoLAN 网络驱动：基于 WinDivert 的网络数据包转发驱动，用于透明模式；需要管理员权限。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "在桌面创建 Infinity AutoLAN 快捷方式。"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Infinity AutoLAN 仅支持 64 位 Windows。"
    Abort
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetShellVarContext all
  nsExec::ExecToLog 'taskkill /F /IM AutoLAN.exe'
  nsExec::ExecToLog 'schtasks.exe /End /TN "Infinity AutoLAN Adapter"'
  nsExec::ExecToLog 'schtasks.exe /Delete /TN "Infinity AutoLAN Adapter" /F'
  nsExec::ExecToLog '"$INSTDIR\resources\native\autolan-helper.exe" driver-uninstall'
  Delete "$SMPROGRAMS\Infinity AutoLAN\Infinity AutoLAN.lnk"
  Delete "$SMPROGRAMS\Infinity AutoLAN\卸载 Infinity AutoLAN.lnk"
  Delete "$SMPROGRAMS\Infinity AutoLAN\项目主页.url"
  RMDir "$SMPROGRAMS\Infinity AutoLAN"
  Delete "$DESKTOP\Infinity AutoLAN.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityAutoLAN"
  DeleteRegKey HKLM "Software\Infinity\AutoLAN"
SectionEnd
