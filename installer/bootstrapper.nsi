Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"

!ifndef VERSION
  !define VERSION "1.0.0"
!endif
!ifndef INNER
  !define INNER "..\build\setup_inner.exe"
!endif
!ifndef OUTFILE
  !define OUTFILE "..\AutoLAN_Setup.exe"
!endif

Name "Infinity AutoLAN 安装程序 ${VERSION}"
OutFile "${OUTFILE}"
RequestExecutionLevel admin
InstallDir "$TEMP\AutoLANInstaller"
AutoCloseWindow true
ShowInstDetails nevershow
BrandingText "Infinity AutoLAN ${VERSION}"

!define MUI_ICON "..\resources\icon.ico"
!define MUI_WELCOMEPAGE_TITLE "Infinity AutoLAN ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "欢迎安装 Infinity AutoLAN —— 多网络与 VPN 智能自动切换工具。$\r$\n$\r$\n安装包会先解压到 %TEMP%\AutoLANInstaller\ 并检查更新，然后启动组件选择安装向导。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

Var UpdateVer

Function .onInit
  ; ---- 运行前检查更新（PowerShell：GitHub Releases API / Gitee latest.json）----
  DetailPrint "正在检查更新…"
  StrCpy $0 "$TEMP\autolan_update_check.ps1"
  FileOpen $1 $0 w
  FileWrite $1 'param([string]$$Current)$\r$\n'
  FileWrite $1 '$$ProgressPreference = "SilentlyContinue"$\r$\n'
  FileWrite $1 '$$urls = @("https://api.github.com/repos/zssx-2026/AutoLAN/releases/latest","https://gitee.com/zssx2026/autolan/raw/main/latest.json")$\r$\n'
  FileWrite $1 'foreach($$u in $$urls){ try { $$r = Invoke-RestMethod -Uri $$u -TimeoutSec 7 -UseBasicParsing -Headers @{"User-Agent"="AutoLAN"} -ErrorAction Stop; if($$r.version){ $$v = $$r.version } elseif($$r.tag_name){ $$v = $$r.tag_name -replace "^v","" } else { $$v = "" }; if($$v){ if([version]$$v -gt [version]$$Current){ Write-Output $$v; exit 2 }; exit 0 } } catch {} }$\r$\n'
  FileWrite $1 'exit 0$\r$\n'
  FileClose $1
  nsExec::ExecToStack 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$TEMP\autolan_update_check.ps1" -Current "${VERSION}"'
  Pop $2
  Pop $3
  Delete "$TEMP\autolan_update_check.ps1"
  ${If} $2 == 2
    StrCpy $UpdateVer $3
    MessageBox MB_YESNO|MB_ICONQUESTION "发现新版本 $UpdateVer（当前安装包 ${VERSION}）！$\r$\n$\r$\n是否打开下载页面获取最新安装包？" IDNO +3
      ExecShell "open" "https://github.com/zssx-2026/AutoLAN/releases/latest"
      Quit
  ${EndIf}
FunctionEnd

Section "Extract"
  DetailPrint "正在解压安装程序到 %TEMP%\AutoLANInstaller…"
  CreateDirectory "$TEMP\AutoLANInstaller"
  SetOutPath "$TEMP\AutoLANInstaller"
  File "/oname=AutoLAN_setup.exe" "${INNER}"
  DetailPrint "正在启动安装向导…"
  ExecWait '"$TEMP\AutoLANInstaller\AutoLAN_setup.exe"' $0
  SetErrorLevel $0
SectionEnd

Function .onGUIEnd
  Delete "$TEMP\AutoLANInstaller\AutoLAN_setup.exe"
FunctionEnd
