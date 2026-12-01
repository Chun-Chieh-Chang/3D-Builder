; An in-place NSIS upgrade does not delete payload files absent from the new package, so a previous version's content-hashed assets would survive; wipe the sidecar payload before the files are laid down.
!macro NSIS_HOOK_PREINSTALL
  RMDir /r "$INSTDIR\mcp"
!macroend
