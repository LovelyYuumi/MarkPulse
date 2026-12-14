; Register only a candidate handler. Never set an extension's default value.
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\MarkPulse.Text" "" "MarkPulse Text"
  WriteRegStr SHCTX "Software\Classes\MarkPulse.Text\DefaultIcon" "" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr SHCTX "Software\Classes\MarkPulse.Text\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "Software\Classes\.txt\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.log\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.json\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.jsonc\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.yaml\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.yml\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.toml\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.csv\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.tsv\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.xml\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.ini\OpenWithProgids" "MarkPulse.Text" ""
  WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "MarkPulse.Text" ""
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegValue SHCTX "Software\Classes\.txt\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.log\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.json\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.jsonc\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.yaml\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.yml\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.toml\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.csv\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.tsv\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.xml\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.ini\OpenWithProgids" "MarkPulse.Text"
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "MarkPulse.Text"
  DeleteRegKey SHCTX "Software\Classes\MarkPulse.Text"
!macroend
