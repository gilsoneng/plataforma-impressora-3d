# Perfis do OrcaSlicer

Uma pasta por impressora, com o mesmo nome do campo "Perfil do fatiador" no painel (Admin → Impressoras):

    profiles/
      creality_k2/
        machine.json
        process_rapida.json
        process_padrao.json
        process_fina.json
        filament_PLA.json
        filament_PLA_SILK.json
        filament_PETG.json
        filament_ABS.json

Como gerar: no OrcaSlicer, escolha a impressora, o processo e o filamento calibrados e use
Arquivo → Exportar → Exportar configurações. Renomeie os arquivos como acima.

Sem perfil para a impressora, o serviço responde com estimativa geométrica.
