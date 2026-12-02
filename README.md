# MeshImage

Web app statica in italiano, HTML/CSS/JavaScript senza librerie o servizi esterni. Aprire `index.html` consente la conversione; per installazione PWA e cache offline servono HTTPS o localhost.

## Avvio locale

Dalla cartella del progetto: `python3 -m http.server 8080`, quindi aprire http://localhost:8080. Per usarla su telefono, servirla via HTTPS. Aprirla una prima volta con rete e attendere “App pronta per l’uso offline”. Su browser compatibili usare “Installa app”, oppure il menu del browser / Aggiungi alla schermata Home su iOS. Le immagini e le parti ricevute restano in memoria e si perdono ricaricando la pagina; salvare il PNG o copiare l’output prima di chiudere.

## Compressione con budget di messaggi

Compressione WebP adattiva (JPEG automatico sui browser senza encoder WebP, inclusi alcuni browser iOS) in scala di grigi, senza dithering. Budget selezionabile: 8, 12 (predefinito), 20 o 32 messaggi. Risoluzione massima: 128, 256 (predefinita) o 512 pixel. L’encoder confronta risoluzioni e qualità WebP da 0.06 a 0.90, scartando i candidati fuori budget e scegliendo il minore errore di luminosità e gradienti rispetto al riferimento. La valutazione usa immagini decodificate e riallineate alla stessa dimensione. Questa misura non garantisce la riconoscibilità di ogni soggetto; l’anteprima mostra esattamente i byte trasmessi. Nessun dettaglio inventato. ICC/EXIF/XMP rimossi. Il budget si applica a ogni immagine, con adattamento della risoluzione: non è una compressione senza perdita.

Binario versione 3: byte versione, larghezza uint16 big endian, altezza uint16 big endian, file WebP compatto. Binario versione 4: stessa intestazione della versione 3, con file JPEG. Anche il destinatario deve aggiornare l’app per leggere la versione 4. Trasporto MI1 invariato, massimo 116 caratteri ASCII per parte. Decoder compatibile con versioni 1 e 2 e con immagini della precedente versione senza budget. Per ridurre il traffico scegliere 8 messaggi; per preservare più dettagli scegliere 20 o 32. L’app non invia automaticamente via radio.

## Invio e ricezione

Scegliere immagine, risoluzione (lato lungo, proporzioni mantenute senza ingrandire) e stile. L’anteprima dopo conversione mostra la qualità trasmessa. Copiare **una parte per messaggio** in MeshCore. Il destinatario deve usare questa stessa app, incollare le parti (anche in ordine diverso, anche in più passaggi) e decodificare. Le parti duplicate identiche vengono ignorate; quelle mancanti sono elencate. Una sola immagine per sessione di ricezione. Non è un formato nativo del client MeshCore e non invia via radio automaticamente.

## Limite e formato

Limite prudente di 120 byte ASCII per parte (intestazione compresa), per lasciare spazio al prefisso del mittente nei canali. Firmware/client diversi possono applicare limiti ulteriori: verificare che il client conservi tutta la prima parte. Riferimenti: https://github.com/meshcore-dev/MeshCore/blob/main/src/helpers/BaseChatMesh.h e https://github.com/meshcore-dev/MeshCore/issues/2583 .

Formato MI1: `MI1:<crc32 di 8 cifre hex>:<indice di 4 cifre>:<totale di 4 cifre>:<base64url>`; intestazione di 23 byte e payload fino a 93 caratteri, totale massimo **116 byte**, sotto il tetto di 120. CRC32 su immagine binaria completa, per rilevare errori accidentali (non autenticazione). Binario: versione 1, larghezza, altezza, bit/pixel (quattro byte), poi pixel per righe, bit più significativi prima. 1 bit bianco/nero; 2 bit quattro grigi; 8 bit RGB332. Trasparenza su bianco. Base64url senza padding. Nessuna compressione dipendente dal browser; risultato deterministico e decoder limitato a 96×96 pixel. Ricostruzione completa alla risoluzione e palette scelte, con perdita rispetto all’originale. Il numero di messaggi cresce con la risoluzione: preferire 16–32 px monocromatici e rispettare i tempi di consegna e le regole locali della rete.

Il service worker precarica tutti gli asset e funziona senza CDN. Per distribuire aggiornamenti incrementare il nome CACHE in sw.js. Nessun tracciamento. Nessun backend.

## Verifica

`node test-codec.cjs` verifica round trip delle modalità, ordine, confini dei pacchetti e rilevamento di corruzione. Test manuale consigliato: inviare parti tra due browser, verificare parti mancanti/duplicate, salvare PNG; poi riaprire in modalità aereo dopo la prima cache completa.
