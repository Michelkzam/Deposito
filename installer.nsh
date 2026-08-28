; Installer.nsh - Personalizacoes do Instalador Deposito PDV

!macro customHeader
!macroend

!macro customInit
  ; Verificar se Node.js esta instalado
  nsExec::ExecToStack 'node --version'
  Pop $0
  ${If} $0 != "0"
    MessageBox MB_ICONEXCLAMATION|MB_YESNO "Node.js nao foi detectado. O programa precisa de Node.js para funcionar.$\nDeseja continuar a instalacao mesmo assim?" IDYES continueinstall IDNO abortinstall
    abortinstall:
      Abort
    continueinstall:
  ${EndIf}
!macroend

!macro customInstallMode
!macroend

!macro customUnInit
  MessageBox MB_YESNO "Deseja manter os dados do sistema (produtos, clientes, configuracoes, WhatsApp)?" IDYES keepdata IDNO removedata
  keepdata:
    Delete "$APPDATA\Deposito PDV\data\licenca.json"
    Goto done
  removedata:
    RMDir /r "$APPDATA\Deposito PDV\data\backups"
    Delete "$APPDATA\Deposito PDV\data\configuracoes.json"
    Delete "$APPDATA\Deposito PDV\data\deposito.db"
    Delete "$APPDATA\Deposito PDV\data\deposito.db-wal"
    Delete "$APPDATA\Deposito PDV\data\deposito.db-shm"
    Delete "$APPDATA\Deposito PDV\data\flowdesk.json"
    Delete "$APPDATA\Deposito PDV\data\licenca.json"
    RMDir "$APPDATA\Deposito PDV\data"
  done:
!macroend
