# Trumpet Lab (v1.0)

Entrenador personal de tècnica de trompeta pensat per funcionar **100% estàtic a GitHub Pages** i **offline** (PWA) en ordinador i tablet.

## Què inclou la v1.0
- **Mode Campanya 5 Semanes (Benjamín Moreno):** les 5 sessions completes amb reordenació inversa automàtica del PDF, auto-gir de les pàgines cap per avall, dosi *Re-entrada (30 min)* vs *Completa (60 min)* i checklist interactiu de 15 passos d'escalfament corporal.
- **Mode Laboratori a la Carta:** generador fisiològic de rutines (20 / 35 / 50 / 75 min) amb selecció de focus (*Equilibrat, So, Flexibilitat, Agilitat, Picat, Estudis Finals*) i estat del llavi (*Tornant de zero, A tope, Recuperació*).
- **Arbre d'Habilitats i Bosses Finals:** progressió per BPM i variacions fins a desbloquejar els **14 Estudis Característics** (mapejats des de la pàg. 196 de l'Arban Ortí), els **12 Estudis d'Estil** (Arban III) i els **Etudes I–III** de Clarke.
- **Mode Faristol (PDF.js + Web Audio API):** visor integrat amb càrrega local dels teus PDFs a IndexedDB (no cal pujar cap PDF a GitHub), metrònom de precisió amb mode progressiu i mode silenci, drone d'afinació transposat a Sib/Do, temporitzador de descans i registre en 2 segons (🟢/🟡/🔴).
- **Progrés i Dades:** gràfic de radar tècnic, evolució de BPM, mapa de calor de les 12 tonalitats i còpia de seguretat en JSON.

## Com desplegar-ho a GitHub Pages en 2 minuts
1. Crea un repositori nou a GitHub (ex. `trumpet-lab`).
2. Puja tots els fitxers d'aquesta carpeta a l'arrel del repositori (`index.html`, `manifest.json`, `sw.js`, `css/`, `js/`, `data/`, `assets/`).
3. Ves a **Settings → Pages → Build and deployment → Source: Deploy from a branch (`main` / `/root`)**.
4. Obre la URL generada (`https://el-teu-usuari.github.io/trumpet-lab/`), ves a **PDFs i Config** i arrossega els teus 6 PDFs un sol cop.
