# MeshImage

Web app statica in italiano, HTML/CSS/JavaScript senza librerie o servizi esterni. Aprire `index.html` consente la conversione; per installazione PWA e cache offline servono HTTPS o localhost.

## Avvio locale

Dalla cartella del progetto: `python3 -m http.server 8080`, quindi aprire http://localhost:8080. Per usarla su telefono, servirla via HTTPS. Aprirla una prima volta con rete e attendere “App pronta per l’uso offline”. Su browser compatibili usare “Installa app”, oppure il menu del browser / Aggiungi alla schermata Home su iOS. Le immagini e le parti ricevute restano in memoria e si perdono ricaricando la pagina; salvare il PNG o copiare l’output prima di chiudere.

## Compressione con budget di messaggi

Compressione WebP adattiva (JPEG automatico sui browser senza encoder WebP, inclusi alcuni browser iOS) in scala di grigi, senza dithering. Budget selezionabile: 8, 12 (predefinito), 20 o 32 messaggi. Risoluzione massima: 128, 256 (predefinita) o 512 pixel. L’encoder confronta risoluzioni e qualità WebP da 0.06 a 0.90, scartando i candidati fuori budget e scegliendo il minore errore di luminosità e gradienti rispetto al riferimento. La valutazione usa immagini decodificate e riallineate alla stessa dimensione. Questa misura non garantisce la riconoscibilità di ogni soggetto; l’anteprima mostra esattamente i byte trasmessi. Nessun dettaglio inventato. ICC/EXIF/XMP rimossi. Il budget si applica a ogni immagine, con adattamento della risoluzione: non è una compressione senza perdita.

Binario versione 3: byte versione, larghezza uint16 big endian, altezza uint16 big endian, file WebP compatto. Binario versione 4: stessa intestazione della versione 3, con file JPEG. Anche il destinatario deve aggiornare l’app per leggere la versione 4. Trasporto MI1 invariato, massimo 116 caratteri ASCII per parte. Decoder compatibile con versioni 1 e 2 e con immagini della precedente versione senza budget. Per ridurre il traffico scegliere 8 messaggi; per preservare più dettagli scegliere 20 o 32. L’app può inviare le parti via Bluetooth a un companion MeshCore su browser compatibili.

## Invio e ricezione

Scegliere immagine, risoluzione (lato lungo, proporzioni mantenute senza ingrandire) e stile. L’anteprima dopo conversione mostra la qualità trasmessa. Copiare **una parte per messaggio** in MeshCore. Il destinatario deve usare questa stessa app, incollare le parti (anche in ordine diverso, anche in più passaggi) e decodificare. Le parti duplicate identiche vengono ignorate; quelle mancanti sono elencate. Una sola immagine per sessione di ricezione. Non è un formato immagine nativo del client MeshCore; il collegamento Bluetooth invia le parti come normali messaggi di testo.

## Limite e formato

Limite prudente di 120 byte ASCII per parte (intestazione compresa), per lasciare spazio al prefisso del mittente nei canali. Firmware/client diversi possono applicare limiti ulteriori: verificare che il client conservi tutta la prima parte. Riferimenti: https://github.com/meshcore-dev/MeshCore/blob/main/src/helpers/BaseChatMesh.h e https://github.com/meshcore-dev/MeshCore/issues/2583 .

Formato MI1: `MI1:<crc32 di 8 cifre hex>:<indice di 4 cifre>:<totale di 4 cifre>:<base64url>`; intestazione di 23 byte e payload fino a 93 caratteri, totale massimo **116 byte**, sotto il tetto di 120. CRC32 su immagine binaria completa, per rilevare errori accidentali (non autenticazione). Binario: versione 1, larghezza, altezza, bit/pixel (quattro byte), poi pixel per righe, bit più significativi prima. 1 bit bianco/nero; 2 bit quattro grigi; 8 bit RGB332. Trasparenza su bianco. Base64url senza padding. Nessuna compressione dipendente dal browser; risultato deterministico e decoder limitato a 96×96 pixel. Ricostruzione completa alla risoluzione e palette scelte, con perdita rispetto all’originale. Il numero di messaggi cresce con la risoluzione: preferire 16–32 px monocromatici e rispettare i tempi di consegna e le regole locali della rete.

Il service worker precarica tutti gli asset e funziona senza CDN. Per distribuire aggiornamenti incrementare il nome CACHE in sw.js. Nessun tracciamento. Nessun backend.

## Verifica

`node test-codec.cjs` verifica round trip delle modalità, ordine, confini dei pacchetti e rilevamento di corruzione. Test manuale consigliato: inviare parti tra due browser, verificare parti mancanti/duplicate, salvare PNG; poi riaprire in modalità aereo dopo la prima cache completa.

## Collegamento Bluetooth web

Aprire via HTTPS o localhost con un browser che esponga Web Bluetooth (ad esempio Chrome su Android). La PWA già memorizzata funziona senza Internet anche con BLE; mantenere Bluetooth acceso. Su iPhone usare Safari con l’estensione [Beacio](https://beacio.com/setup) installata e abilitata per il sito HTTPS di MeshImage, quindi ricaricare la pagina. Beacio espone la stessa API standard `navigator.bluetooth`: il trasporto MeshCore non richiede SDK o script remoti aggiuntivi. La compatibilità effettiva con i companion deve essere verificata su iPhone. Per la prima prova usare una scheda Safari; verificare separatamente il comportamento della PWA dalla schermata Home e la sospensione in background. Un semplice indirizzo HTTP della LAN non abilita Web Bluetooth.

1. Usare firmware MeshCore **companion BLE** e scollegare eventuali altre app dal dispositivo. Il solo modello della scheda non garantisce il firmware corretto.
2. Premere **Collega radio**, scegliere il dispositivo e completare eventuali richieste di associazione del sistema. Attendere la lettura di canali e contatti.
3. In **Destinazione**, scegliere **Canale** oppure **Messaggio diretto**. Per il canale selezionare un canale già configurato sulla radio; per il diretto scegliere esplicitamente un contatto personale già presente sulla radio (repeater e room server sono esclusi). La ricezione automatica raccoglie immagini soltanto dalla destinazione selezionata: sceglierla prima che arrivino le parti. La sincronizzazione consuma la coda messaggi del companion, anche per gli altri canali e i messaggi non immagine; non usarla contemporaneamente a un altro client se occorre conservarne la coda.
4. Convertire un’immagine e premere **Invia via Bluetooth**. La pausa predefinita è 15 secondi, configurabile: non garantisce il rispetto del duty cycle per ogni configurazione radio, adattarla alla propria rete. **Ferma invio** arresta le parti successive; una parte già accettata può ancora essere trasmessa. Un nuovo invio riparte dalla prima parte.
5. Sul destinatario aprire MeshImage e collegare il proprio companion. Per i canali selezionare lo stesso canale configurato con la stessa chiave; per i diretti selezionare **Messaggio diretto** e il contatto del mittente. Le parti MI1 vengono ricomposte automaticamente; la scheda Ricevi mostra avanzamento e PNG finale.

Sono supportati invio e ricezione immagini **nei canali e nei messaggi diretti**. Nei canali la conferma significa soltanto accettazione del companion locale. Nei diretti ogni parte attende il push ACK con il codice fornito dalla radio: conferma la ricezione del companion destinatario, non la ricostruzione dell’immagine in MeshImage. Il timeout di consegna è la stima del firmware più 2 secondi. Si può scegliere da 1 a 3 tentativi per parte (predefinito: 2), con la pausa configurata fra i tentativi; si ritenta solo quando manca l’ACK, mantenendo testo e timestamp e incrementando il numero di tentativo. Errori di comando, disconnessioni o esaurimento dei tentativi arrestano l’invio senza passare alla parte successiva. Un ACK mancante non prova la mancata ricezione, quindi sono possibili duplicati, che MeshImage ignora. Non esiste ancora un riscontro applicativo delle parti mancanti; si possono reinviare le parti manualmente. Dopo un timeout di risposta a un comando il collegamento viene chiuso per evitare di associare una risposta tardiva al comando successivo. Ricollegare manualmente la radio. Tenere la pagina in primo piano e lo schermo acceso durante il trasferimento; le ricezioni restano in memoria e si perdono ricaricando. Una sola immagine per ricezione; azzerare per iniziarne un’altra. Non vengono modificati canali o impostazioni radio. I contatti vengono riletti ricollegando la radio. Il protocollo usa prefissi di chiave di 6 byte: in caso di collisione tra i contatti caricati, il diretto viene bloccato per evitare destinatari ambigui.

### Collegamento su Safari/Beacio

La versione **Collegamento v15** ripristina il trasporto Bluetooth precedente al commit `8cbdcfe` (`feat: improve Bluetooth connection handling and error diagnostics for Safari/Beacio`), segnalato come funzionante su iPhone. Sono ripristinati la sequenza originale di connessione, la registrazione delle notifiche prima di `startNotifications()` e i controlli su `device.gatt`. Sono rimossi i tentativi automatici e l’attesa aggiuntiva introdotti successivamente. Gli aggiornamenti a immagini e salvataggio PNG restano disponibili.

Dopo la pubblicazione, ricaricare il sito HTTPS in Safari con Beacio autorizzato e controllare **Collegamento v15** prima di premere Collega radio. Il ripristino è verificato con test simulati; la conferma della risoluzione richiede una prova reale su iPhone.

Implementazione locale senza CDN: `meshcore-ble.js` gestisce GATT e la coda dei comandi; `bluetooth-ui.js` collega trasporto e codec. Riferimenti verificati: [protocollo companion](https://docs.meshcore.io/companion_protocol/) e [implementazione JavaScript ufficiale](https://github.com/meshcore-dev/meshcore.js). Compatibilità hardware e prestazioni richiedono una prova con i companion reali.

`node test-ble.cjs` verifica con GATT simulato inizializzazione, canali, lista contatti, ordine dei comandi e completamento delle scritture GATT, formato dei messaggi diretti e di canale, ricezione legacy/V3, ACK corretti/errati/anticipati/mancanti, annullamento, collisioni dei prefissi, disconnessione e timeout. `node test-bluetooth-ui.cjs` verifica gli stati dell’interfaccia, scelta esplicita del contatto, reinvii limitati con identità invariata, arresto, filtri per mittente/canale e protezione dai prefissi ambigui senza radio.
