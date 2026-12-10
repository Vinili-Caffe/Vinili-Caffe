; Passaggi in più dell'installer di Windows (Tauri: bundle.windows.nsis.installerHooks).
;
; Dalla 0.6.0 l'app si chiama «Vinili» (prima «Vinili & Caffè»): l'installer nuovo va in %LOCALAPPDATA%\Vinili.
; Prima di installare togliamo in silenzio la vecchia installazione, così non restano due app, due collegamenti
; sul desktop e due voci in «App installate». I dati dell'app (accesso, preferenze, notifiche) NON si toccano:
; stanno nella cartella dell'identificativo it.viniliecaffe.desktop, che è rimasto lo stesso.

!macro NSIS_HOOK_PREINSTALL
  StrCpy $R9 "$LOCALAPPDATA\Vinili & Caffè"
  ${If} ${FileExists} "$R9\uninstall.exe"
    DetailPrint "Tolgo la versione precedente (Vinili & Caffè)…"
    ; _?= fa aspettare la fine della disinstallazione (senza, il disinstallatore si copia e torna subito)
    ExecWait '"$R9\uninstall.exe" /S _?=$R9'
    Delete "$R9\uninstall.exe"
    RMDir "$R9"
    ; voce in «App installate» e chiave del vecchio nome, se il disinstallatore le ha lasciate
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vinili & Caffè"
  ${EndIf}
!macroend
