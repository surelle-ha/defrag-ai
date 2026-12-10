; Keep Defrag's shortcut identity while selecting a fresh, explicit icon resource.
; Tauri's default shortcut has no IconLocation and can retain an old cached EXE icon.
!macro DefragRefreshShortcutIcon shortcut
  !insertmacro IsShortcutTarget "${shortcut}" "$INSTDIR\${MAINBINARYNAME}.exe"
  Pop $ShortcutTargetMatches
  ${If} $ShortcutTargetMatches = 1
    !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
    ${If} $0 P<> 0
      ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
      ${If} $1 P<> 0
        ${IPersistFile::Load} $1 '("${shortcut}", ${STGM_READWRITE})'
        ${IShellLink::SetIconLocation} $0 '(w "$INSTDIR\taskbar\defrag-portrait.ico", i 0)'
        ${IPersistFile::Save} $1 '("${shortcut}",1)'
        ${IUnknown::Release} $1 ""
      ${EndIf}
      ${IUnknown::Release} $0 ""
    ${EndIf}
    System::Call 'SHELL32::SHChangeNotify(i 0x00002000, i 0x00001005, w "${shortcut}", p 0)'
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro DefragRefreshShortcutIcon "$DESKTOP\${PRODUCTNAME}.lnk"
  !insertmacro DefragRefreshShortcutIcon "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  ${If} $AppStartMenuFolder != ""
    !insertmacro DefragRefreshShortcutIcon "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
  ${EndIf}

  ; Preserve pin positions and touch only links targeting this installed application.
  ClearErrors
  FindFirst $R7 $R8 "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\*.lnk"
  ${IfNot} ${Errors}
    ${DoWhile} $R8 != ""
      !insertmacro DefragRefreshShortcutIcon "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\$R8"
      FindNext $R7 $R8
    ${Loop}
    FindClose $R7
  ${EndIf}
  System::Call 'SHELL32::SHChangeNotify(i 0x00002000, i 0x00001005, w "$INSTDIR\${MAINBINARYNAME}.exe", p 0)'
!macroend
