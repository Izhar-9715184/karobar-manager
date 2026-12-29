; Windows installer: adds Karobar Manager shortcuts that open the online app in its own window.
Unicode true
!define NAME "Karobar Manager"
!define URL "https://izhar-9715184.github.io/karobar-manager/index.html"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\KarobarManager"
Name "${NAME}"
OutFile "../docs/download/KarobarManagerSetup.exe"
InstallDir "$LOCALAPPDATA\KarobarManager"
RequestExecutionLevel user
Icon "icon.ico"
UninstallIcon "icon.ico"
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
Var Browser

Section
  SetOutPath "$INSTDIR"
  File "icon.ico"
  WriteUninstaller "$INSTDIR\uninstall.exe"
  StrCpy $Browser "$PROGRAMFILES32\Microsoft\Edge\Application\msedge.exe"
  IfFileExists $Browser found
  StrCpy $Browser "$PROGRAMFILES64\Microsoft\Edge\Application\msedge.exe"
  IfFileExists $Browser found
  StrCpy $Browser "$PROGRAMFILES64\Google\Chrome\Application\chrome.exe"
  IfFileExists $Browser found
  StrCpy $Browser "$PROGRAMFILES32\Google\Chrome\Application\chrome.exe"
  IfFileExists $Browser found
  StrCpy $Browser "$LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  IfFileExists $Browser found
    CreateShortcut "$DESKTOP\${NAME}.lnk" "${URL}" "" "$INSTDIR\icon.ico"
    CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "${URL}" "" "$INSTDIR\icon.ico"
    Goto done
  found:
    CreateShortcut "$DESKTOP\${NAME}.lnk" $Browser "--app=${URL}" "$INSTDIR\icon.ico"
    CreateShortcut "$SMPROGRAMS\${NAME}.lnk" $Browser "--app=${URL}" "$INSTDIR\icon.ico"
  done:
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  MessageBox MB_OK "Karobar Manager is installed. Open it from the Desktop icon." /SD IDOK
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${NAME}.lnk"
  Delete "$SMPROGRAMS\${NAME}.lnk"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNKEY}"
SectionEnd
