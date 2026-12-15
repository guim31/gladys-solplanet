// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of the Gladys
// interface. German says "du", Spanish "usted". Vocabulary of the Gladys
// front (front/src/config/i18n) where it has the word. Brands stay as is.
// test/i18n.test.js checks every table.
// -----------------------------------------------------------------------------

/** Feature and device names, frozen by Gladys when the device is created. */
export const NAMES = {
  en: {
    inverter_device: 'inverter',
    battery_device: 'battery',
    meter_device: 'meter',
    power: 'Production power',
    pv_power: 'PV power',
    yield_today: 'Production today',
    yield_total: 'Total production',
    pv_voltage: (n) => `PV input ${n} voltage`,
    pv_current: (n) => `PV input ${n} current`,
    inverter_temperature: 'Inverter temperature',
    status: 'Inverter state',
    online: 'Online',
    battery_level: 'Battery level',
    charge_power: 'Charge power',
    discharge_power: 'Discharge power',
    charge_total: 'Charge index',
    discharge_total: 'Discharge index',
    battery_temperature: 'Battery temperature',
    battery_status: 'Battery state',
    grid_power: 'Grid (import +, export −)',
    import_total: 'Grid import index',
    export_total: 'Grid export index',
  },
  fr: {
    inverter_device: 'onduleur',
    battery_device: 'batterie',
    meter_device: 'compteur',
    power: 'Puissance de production',
    pv_power: 'Puissance PV',
    yield_today: 'Production du jour',
    yield_total: 'Production totale',
    pv_voltage: (n) => `Tension entrée PV ${n}`,
    pv_current: (n) => `Intensité entrée PV ${n}`,
    inverter_temperature: 'Température onduleur',
    status: "État de l'onduleur",
    online: 'En ligne',
    battery_level: 'Niveau de batterie',
    charge_power: 'Puissance de charge',
    discharge_power: 'Puissance de décharge',
    charge_total: 'Index de charge',
    discharge_total: 'Index de décharge',
    battery_temperature: 'Température batterie',
    battery_status: 'État de la batterie',
    grid_power: 'Réseau (import +, export −)',
    import_total: 'Index import réseau',
    export_total: 'Index export réseau',
  },
  de: {
    inverter_device: 'Wechselrichter',
    battery_device: 'Batterie',
    meter_device: 'Zähler',
    power: 'Produktionsleistung',
    pv_power: 'PV-Leistung',
    yield_today: 'Produktion heute',
    yield_total: 'Gesamtproduktion',
    pv_voltage: (n) => `Spannung PV-Eingang ${n}`,
    pv_current: (n) => `Strom PV-Eingang ${n}`,
    inverter_temperature: 'Wechselrichtertemperatur',
    status: 'Wechselrichterzustand',
    online: 'Online',
    battery_level: 'Batteriestand',
    charge_power: 'Ladeleistung',
    discharge_power: 'Entladeleistung',
    charge_total: 'Lade-Index',
    discharge_total: 'Entlade-Index',
    battery_temperature: 'Batterietemperatur',
    battery_status: 'Batteriezustand',
    grid_power: 'Netz (Bezug +, Einspeisung −)',
    import_total: 'Netzbezugszähler',
    export_total: 'Netzeinspeisezähler',
  },
  es: {
    inverter_device: 'inversor',
    battery_device: 'batería',
    meter_device: 'contador',
    power: 'Potencia de producción',
    pv_power: 'Potencia FV',
    yield_today: 'Producción de hoy',
    yield_total: 'Producción total',
    pv_voltage: (n) => `Tensión entrada FV ${n}`,
    pv_current: (n) => `Corriente entrada FV ${n}`,
    inverter_temperature: 'Temperatura del inversor',
    status: 'Estado del inversor',
    online: 'En línea',
    battery_level: 'Nivel de batería',
    charge_power: 'Potencia de carga',
    discharge_power: 'Potencia de descarga',
    charge_total: 'Índice de carga',
    discharge_total: 'Índice de descarga',
    battery_temperature: 'Temperatura de la batería',
    battery_status: 'Estado de la batería',
    grid_power: 'Red (importación +, exportación −)',
    import_total: 'Índice de importación de la red',
    export_total: 'Índice de exportación de la red',
  },
};

/** The inverter states (decode.js STATUS_KEYS, plus `unknown`). */
export const STATUS_LABELS = {
  en: {
    waiting: 'Waiting',
    normal: 'Normal',
    fault: 'Fault',
    checking: 'Checking',
    offline: 'Offline',
    unknown: 'Unknown',
  },
  fr: {
    waiting: 'En attente',
    normal: 'Normal',
    fault: 'Défaut',
    checking: 'Vérification',
    offline: 'Hors ligne',
    unknown: 'Inconnu',
  },
  de: {
    waiting: 'Wartet',
    normal: 'Normal',
    fault: 'Fehler',
    checking: 'Prüfung',
    offline: 'Offline',
    unknown: 'Unbekannt',
  },
  es: {
    waiting: 'En espera',
    normal: 'Normal',
    fault: 'Fallo',
    checking: 'Comprobación',
    offline: 'Sin conexión',
    unknown: 'Desconocido',
  },
};

/** The battery states (decode.js BATTERY_STATUS_KEYS). */
export const BATTERY_LABELS = {
  en: {
    idle: 'Idle',
    charging: 'Charging',
    discharging: 'Discharging',
    fault: 'Fault',
    unknown: 'Unknown',
  },
  fr: {
    idle: 'Au repos',
    charging: 'En charge',
    discharging: 'En décharge',
    fault: 'Défaut',
    unknown: 'Inconnu',
  },
  de: {
    idle: 'Ruhe',
    charging: 'Lädt',
    discharging: 'Entlädt',
    fault: 'Fehler',
    unknown: 'Unbekannt',
  },
  es: {
    idle: 'En reposo',
    charging: 'Cargando',
    discharging: 'Descargando',
    fault: 'Fallo',
    unknown: 'Desconocido',
  },
};

/** Messages: connection status, action results, widget, scene action. */
export const TEXT = {
  notConfigured: {
    en: 'Enter the IP address of your Solplanet dongle.',
    fr: "Saisissez l'adresse IP de votre clé Solplanet.",
    de: 'Gib die IP-Adresse deines Solplanet-Dongles ein.',
    es: 'Introduzca la dirección IP de su dongle Solplanet.',
  },
  initFailed: {
    en: 'Initialization failed, check the integration logs.',
    fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
    de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
    es: 'La inicialización ha fallado, consulte los registros de la integración.',
  },
  noneAnswers: {
    en: 'No Solplanet dongle answers. Use "Test the connection" for the details.',
    fr: 'Aucune clé Solplanet ne répond. Utilisez « Tester la connexion » pour le détail.',
    de: 'Kein Solplanet-Dongle antwortet. Nutze „Verbindung testen“ für die Details.',
    es: 'Ningún dongle Solplanet responde. Use «Probar la conexión» para ver los detalles.',
  },
  // Pieces of the "Test the connection" report.
  found: {
    en: (s) => `${s.inverters} inverter(s), ${s.batteries} battery(ies), meter: ${s.meter}`,
    fr: (s) => `${s.inverters} onduleur(s), ${s.batteries} batterie(s), compteur : ${s.meter}`,
    de: (s) => `${s.inverters} Wechselrichter, ${s.batteries} Batterie(n), Zähler: ${s.meter}`,
    es: (s) => `${s.inverters} inversor(es), ${s.batteries} batería(s), contador: ${s.meter}`,
  },
  yes: { en: 'yes', fr: 'oui', de: 'ja', es: 'sí' },
  no: { en: 'no', fr: 'non', de: 'nein', es: 'no' },
  asleep: {
    en: 'the dongle answers, the inverter is asleep (night)',
    fr: "la clé répond, l'onduleur dort (nuit)",
    de: 'der Dongle antwortet, der Wechselrichter schläft (Nacht)',
    es: 'el dongle responde, el inversor está en reposo (noche)',
  },
  unreachable: {
    en: 'no answer (address, network, or dongle off at night)',
    fr: 'aucune réponse (adresse, réseau, ou clé éteinte la nuit)',
    de: 'keine Antwort (Adresse, Netzwerk, oder Dongle nachts aus)',
    es: 'sin respuesta (dirección, red, o dongle apagado por la noche)',
  },
  refused: {
    en: 'answers, but not like a Solplanet dongle',
    fr: 'répond, mais pas comme une clé Solplanet',
    de: 'antwortet, aber nicht wie ein Solplanet-Dongle',
    es: 'responde, pero no como un dongle Solplanet',
  },
  invalidHosts: {
    en: 'Ignored addresses:',
    fr: 'Adresses ignorées :',
    de: 'Ignorierte Adressen:',
    es: 'Direcciones ignoradas:',
  },
  nothingToTest: {
    en: 'Nothing to test: enter the IP address of the dongle first.',
    fr: "Rien à tester : saisissez d'abord l'adresse IP de la clé.",
    de: 'Nichts zu testen: Gib zuerst die IP-Adresse des Dongles ein.',
    es: 'Nada que probar: introduzca primero la dirección IP del dongle.',
  },
  // Widget.
  pickInverter: {
    en: 'Choose a Solplanet inverter in the settings of this widget.',
    fr: 'Choisissez un onduleur Solplanet dans les réglages de ce widget.',
    de: 'Wähle in den Einstellungen dieses Widgets einen Solplanet-Wechselrichter aus.',
    es: 'Elija un inversor Solplanet en la configuración de este widget.',
  },
  noData: {
    en: 'No reading from this inverter yet: it may be asleep (night) or unreachable.',
    fr: 'Pas encore de mesure de cet onduleur : il dort peut-être (nuit) ou il est injoignable.',
    de: 'Noch keine Messung von diesem Wechselrichter: Er schläft vielleicht (Nacht) oder ist nicht erreichbar.',
    es: 'Todavía no hay medidas de este inversor: puede estar en reposo (noche) o inaccesible.',
  },
  production: { en: 'Production', fr: 'Production', de: 'Produktion', es: 'Producción' },
  today: { en: 'Today', fr: "Aujourd'hui", de: 'Heute', es: 'Hoy' },
  grid: { en: 'Grid', fr: 'Réseau', de: 'Netz', es: 'Red' },
  battery: { en: 'Battery', fr: 'Batterie', de: 'Batterie', es: 'Batería' },
  charging: { en: 'Charging', fr: 'Charge', de: 'Laden', es: 'Carga' },
  discharging: { en: 'Discharging', fr: 'Décharge', de: 'Entladen', es: 'Descarga' },
  resting: { en: 'At rest', fr: 'Au repos', de: 'Ruhe', es: 'En reposo' },
  importing: { en: 'Importing', fr: 'Soutirage', de: 'Bezug', es: 'Importación' },
  exporting: { en: 'Exporting', fr: 'Injection', de: 'Einspeisung', es: 'Exportación' },
  balanced: { en: 'Balanced', fr: 'Équilibre', de: 'Ausgeglichen', es: 'Equilibrio' },
  inverter: { en: 'Inverter', fr: 'Onduleur', de: 'Wechselrichter', es: 'Inversor' },
  updated: { en: 'Updated', fr: 'Mis à jour', de: 'Aktualisiert', es: 'Actualizado' },
  chart: {
    en: 'Production and grid',
    fr: 'Production et réseau',
    de: 'Produktion und Netz',
    es: 'Producción y red',
  },
  // Scene action.
  summary: {
    en: (s) =>
      `Solar: ${s.power} now, ${s.today} today.` +
      (s.grid ? ` Grid: ${s.grid}.` : '') +
      (s.battery ? ` Battery: ${s.battery}.` : ''),
    fr: (s) =>
      `Solaire : ${s.power} en ce moment, ${s.today} aujourd'hui.` +
      (s.grid ? ` Réseau : ${s.grid}.` : '') +
      (s.battery ? ` Batterie : ${s.battery}.` : ''),
    de: (s) =>
      `Solar: gerade ${s.power}, heute ${s.today}.` +
      (s.grid ? ` Netz: ${s.grid}.` : '') +
      (s.battery ? ` Batterie: ${s.battery}.` : ''),
    es: (s) =>
      `Solar: ${s.power} ahora, ${s.today} hoy.` +
      (s.grid ? ` Red: ${s.grid}.` : '') +
      (s.battery ? ` Batería: ${s.battery}.` : ''),
  },
  unknownInverter: {
    en: 'Unknown inverter: choose a Solplanet inverter of the integration.',
    fr: "Onduleur inconnu : choisissez un onduleur Solplanet de l'intégration.",
    de: 'Unbekannter Wechselrichter: Wähle einen Solplanet-Wechselrichter der Integration.',
    es: 'Inversor desconocido: elija un inversor Solplanet de la integración.',
  },
  noReading: {
    en: 'No reading from this Solplanet inverter yet.',
    fr: 'Pas encore de mesure de cet onduleur Solplanet.',
    de: 'Noch keine Messung von diesem Solplanet-Wechselrichter.',
    es: 'Todavía no hay medidas de este inversor Solplanet.',
  },
};

export const LANGUAGE_KEYS = ['en', 'fr', 'de', 'es'];

/** The text of a table in a language, English when missing. */
export const t = (text, language) => text?.[language] ?? text?.en;

/** A multi-language object built per language. */
export const perLanguage = (build) =>
  Object.fromEntries(LANGUAGE_KEYS.map((language) => [language, build(language)]));

/**
 * A failure of an action: Gladys shows a thrown error in red, with its
 * multi-language message (a resolved value is shown in green).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/** A power in the user's language: "850 W", "1,2 kW". */
export function formatPower(watts, language) {
  const abs = Math.abs(watts);
  if (abs < 1000) {
    return `${Math.round(abs)} W`;
  }
  return `${(abs / 1000).toLocaleString(language, { maximumFractionDigits: 1 })} kW`;
}

/** An energy in the user's language: "12,3 kWh". */
export const formatEnergy = (kwh, language) =>
  `${kwh.toLocaleString(language, { maximumFractionDigits: 1 })} kWh`;
