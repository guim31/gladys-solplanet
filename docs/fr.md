# Solplanet

## Présentation

Cette intégration lit vos **onduleurs Solplanet** (AISWEI, aussi vendus sous les marques Rahvolt et
VoltX) **sur votre réseau local**, par la clé Wi-Fi ou LAN Solplanet, sans le cloud. Elle publie un
appareil Gladys par onduleur (production, compteurs d'énergie, tension et intensité de chaque
entrée PV, température, état), un pour la **batterie** d'un onduleur hybride, et un pour le
**compteur d'énergie** quand la clé en lit un (import et export réseau).

Elle est en **lecture seule** : l'intégration n'envoie jamais de réglage à la clé, à l'onduleur ni
à la batterie.

> **Développée sans le matériel : vos retours sont les bienvenus.** Le décodage suit l'intégration
> Home Assistant `home-assistant-solplanet` et les vraies réponses publiées par ses utilisateurs,
> mais il n'a jamais tourné face à une vraie clé. Signalez ce que vous voyez sur le forum Gladys ou
> dans les issues GitHub.

Cette intégration n'est pas affiliée à Solplanet ni à AISWEI.

## Prérequis

- Gladys Assistant **5.1.0** ou plus récent.
- Un onduleur Solplanet avec sa **clé** (Wi-Fi ou LAN, par exemple Ai-Dongle BA1300-30,
  B51312-30, ASW-WLAN-G1), branchée sur le même réseau que Gladys. Donnez à la clé une **adresse IP
  fixe** dans votre box.
- Gladys doit joindre la clé sur le **port TCP 443** (clés récentes, HTTPS) ou **8484** (plus
  anciennes). Aucun identifiant, aucun compte cloud.

## Configuration

Ouvrez **Intégrations → Solplanet → Configuration** :

| Champ                | Ce qu'il faut saisir                                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Adresse IP de la clé | L'adresse seule (`192.0.2.10`) : le port est trouvé tout seul. Plusieurs clés : séparez-les par des virgules.        |
| Rafraîchissement     | Toutes les 30 s, toutes les minutes (par défaut), toutes les 2 ou 5 minutes.                                         |
| Langue des textes    | Noms des appareils et fonctionnalités (figés à l'ajout), état de l'onduleur, textes des scènes. Français par défaut. |

Cliquez ensuite sur **Tester la connexion** : pour chaque clé, elle indique le protocole trouvé
(API V1 ou V2, HTTPS ou HTTP, port) et les onduleurs, batteries et compteur qu'elle sert. Les
appareils trouvés apparaissent dans l'onglet **Découverte** : ajoutez-les à Gladys.

L'intégration essaie, dans cet ordre : V2 en HTTPS sur le port 443, V2 en HTTP sur le port 8484, V1
en HTTP sur le port 8484, et garde le premier qui répond. Pour en imposer un, écrivez-le dans
l'adresse : `https://192.0.2.10` ou `192.0.2.10:8484`.

**Ne surchargez pas la clé.** Elle est petite et l'application Solplanet la lit aussi :
l'intégration n'envoie qu'une requête à la fois, et 60 secondes est la cadence conseillée par les
utilisateurs de Solplanet. Chaque cycle fait une requête pour la liste des onduleurs, une par
onduleur, une par batterie et une pour le compteur.

## Ce que montre chaque appareil

**Onduleur** (`Solplanet <modèle> <fin du numéro de série>`) :

| Fonctionnalité                  | Type Gladys                                     | Remarques                                                            |
| ------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------- |
| Puissance de production         | `energy-production-sensor` / `power`            | Sortie AC, W                                                         |
| Puissance PV                    | `energy-production-sensor` / `power`            | Onduleurs hybrides seulement : puissance des panneaux, W             |
| Production du jour              | `energy-production-sensor` / `daily-production` | kWh                                                                  |
| Production totale               | `energy-production-sensor` / `index`            | kWh, ne recule jamais                                                |
| Tension / intensité entrée PV n | `energy-sensor` / `voltage`, `current`          | Une paire par entrée déclarée par l'onduleur (les inutilisées à 0)   |
| Température onduleur            | `device-temperature-sensor` / `decimal`         | °C                                                                   |
| État de l'onduleur              | `text`                                          | En attente, Normal, Défaut (avec son code), Vérification, Hors ligne |
| En ligne                        | `input` / `binary`                              | 0 la nuit, quand l'onduleur dort                                     |

**Batterie** d'un onduleur hybride (`Solplanet batterie <fin du numéro de série>`) : niveau de
batterie (%), puissance de charge et puissance de décharge (W), index de charge et de décharge
(kWh), température batterie, état de la batterie (au repos, en charge, en décharge, défaut). Le
sens vient de l'état de la batterie : le signe de la puissance batterie de la clé n'est pas le même
sur tous les firmwares.

**Compteur d'énergie** (`Solplanet <nom du compteur>`) : puissance réseau (W, **import positif,
export négatif**), index import réseau et index export réseau (kWh). Les index sont des
fonctionnalités `grid-sensor` : Gladys ne compte pas le compteur Solplanet comme un consommateur à
côté de votre compteur principal.

Les valeurs inconnues (les marqueurs « tout à 1 » de la clé) ne sont jamais publiées. Un compteur
cumulé n'est jamais publié à 0 ni en dessous de sa dernière valeur (une clé qui redémarre répond
des zéros un instant).

## Widget

**Vue solaire** : la production instantanée et du jour, l'échange avec le réseau (avec un
compteur), le niveau de batterie et sa puissance de charge ou de décharge (hybrides), la courbe sur
24 h de la production et du réseau, et une liste d'état (soutirage ou injection, batterie, état de
l'onduleur, heure de la dernière mesure). Réglages : l'onduleur (une batterie ou un compteur de la
même clé convient aussi), et un interrupteur pour la courbe et pour la liste d'état.

## Déclencheur de scène

**L'état de l'onduleur a changé** : se déclenche quand un onduleur passe dans un autre état : En
attente, Normal, Défaut, Vérification, ou **Hors ligne** (la clé ou l'onduleur ne répond plus, ce
qui arrive chaque nuit sur la plupart des installations). Filtrez sur l'onduleur et sur les nouveaux
états. Variables : `status`, `previous_status`, `status_label` (dans la langue de la configuration)
et `error_code` (0 s'il n'y en a pas).

## Action de scène

**Obtenir le bilan solaire** : la dernière mesure d'un onduleur, sans requête à la clé. Sorties :
une phrase toute faite (`summary`), `online`, `power` (W), `yield_today` (kWh), `grid_power` (W,
import positif, 0 sans compteur) et `battery_level` (%, 0 sans batterie).

## Exemples de scènes

- Chaque soir à 21 h, **Obtenir le bilan solaire**, puis envoyer `summary` dans un message.
- **L'état de l'onduleur a changé** vers **Défaut** : envoyer un message avec `status_label` et
  `error_code`.
- Avec le compteur : quand la puissance réseau passe sous −1500 W (injection), lancer le
  chauffe-eau.

## Appareils pris en charge

Onduleurs Solplanet monophasés, triphasés et hybrides derrière une clé Solplanet, API V1 ou V2. La
batterie demande une clé V2 (l'API V1 ne la sert pas). Un second compteur (sous-compteur) n'est pas
lu. Le compteur prend le nom que lui donne la clé (par exemple EASTRON SDM230).

## Dépannage

- **Aucune réponse** : vérifiez l'adresse, que la clé est sur le même réseau ou VLAN que Gladys (le
  Wi-Fi invité l'isole), et que le port 443 ou 8484 est joignable. Une clé alimentée par l'onduleur
  s'éteint la nuit : testez en journée.
- **L'onduleur n'apparaît pas avant le lever du soleil** : certaines clés listent un onduleur
  fantôme jusqu'au réveil de l'onduleur. L'intégration l'ignore et ajoute l'onduleur à la première
  vraie mesure.
- **Répond, mais pas comme une clé Solplanet** : un autre appareil a cette adresse, ou le firmware
  parle une autre API. Ouvrez une issue avec la réponse de `https://<adresse>/getdev.cgi?device=2`.
- **Mesures lentes ou manquantes** : choisissez un rafraîchissement plus lent, et évitez que
  d'autres outils lisent la clé en même temps.
- Journaux détaillés : réglez `LOG_LEVEL=debug` pour l'intégration.

## Limites

- Lecture seule : pas de mode batterie, pas de plages horaires, pas de limitation de puissance.
- Local seulement : une clé qui ne parle qu'au cloud Solplanet ne peut pas être lue.
- Aucune consommation de la maison n'est calculée : elle serait fausse quand les mesures arrivent
  à des moments différents.
- Les compteurs journaliers du compteur, les tensions AC et la fréquence ne sont pas publiés.
- Développée sans le matériel : les échelles des champs viennent de l'intégration Home Assistant et
  n'ont pas été vérifiées face à une vraie clé.

## Crédits

L'API de la clé, les noms et les échelles des champs viennent de
[zbigniewmotyka/home-assistant-solplanet](https://github.com/zbigniewmotyka/home-assistant-solplanet)
et de sa reprise maintenue
[calvinbui/home-assistant-solplanet](https://github.com/calvinbui/home-assistant-solplanet) (MIT).
