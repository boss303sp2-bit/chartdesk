; Close the built-in Schwab helper before files are replaced or removed,
; otherwise Windows won't let the installer overwrite chartdesk-helper.exe.
!macro NSIS_HOOK_PREINSTALL
  nsExec::Exec 'taskkill /F /T /IM chartdesk-helper.exe'
  Sleep 800
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::Exec 'taskkill /F /T /IM chartdesk-helper.exe'
  Sleep 800
!macroend
