// Entity pools for the Part 2 evaluator datasets. Vendors that also appear in the
// live miner answers (Siemens, Schaeffler) are excluded from generated scenarios so
// the adapter never trains on the same strings the miner returns verbatim.
export const VENDORS = [
  'Beckhoff Automation', 'Nordwind Logistics', 'Trumpf Werkzeugmaschinen', 'Festo SE', 'Lenze SE',
  'Phoenix Contact', 'Wacker Neuson', 'Krones AG', 'GEA Group', 'Sartorius AG', 'Jenoptik AG',
  'Pfeiffer Vacuum', 'Kion Group', 'Nordex SE', 'Gerresheimer AG', 'ElringKlinger AG', 'Duerr AG',
  'Rational AG', 'Hella GmbH', 'Mahle GmbH', 'Brose Fahrzeugteile', 'Ziehl-Abegg SE', 'Vossloh AG',
  'Stabilus SE', 'Suedzucker AG', 'Salzgitter AG', 'Kloeckner & Co', 'Bilfinger SE'
];

export const BUYERS = [
  'Halden Industrial Supply', 'Marlow Components Ltd', 'Ostwald Fertigung GmbH', 'Prairie Machine Works',
  'Kestrel Electronics BV', 'Tavira Precision SA', 'Norrland Verkstad AB', 'Cobalt Systems Inc',
  'Rivera Packaging SL', 'Bluecrest Assembly Ltd', 'Fenwick Robotics', 'Aster Marine Supply'
];

export const JURISDICTIONS = ['DE', 'NL', 'SE', 'FR', 'GB', 'US', 'PL', 'AT', 'CH', 'DK'];

export const ITEMS = [
  'industrial CNC controllers', 'enterprise NVMe drives', 'cold-chain IoT loggers', 'rackmount PDU units',
  'optical 100G transceivers', 'DIN-rail PLC modules', 'precision servo actuators', 'edge firewall appliances',
  'hydraulic manifolds', 'linear guide rails', 'servo drive cabinets', 'laser distance sensors'
];

export const DOC_TYPES = ['commercial invoice', 'packing list', 'certificate of origin', 'bill of lading', 'proforma invoice'];

export const CONTRACT_KINDS = [
  { clause: 'delivery within {n} days of purchase order acceptance', metric: 'delivery' },
  { clause: 'monthly uptime of at least {pct}%', metric: 'uptime' },
  { clause: 'a maximum defect rate of {pct}% per shipment', metric: 'defects' },
  { clause: 'payment within {n} days of invoice receipt', metric: 'payment' },
  { clause: 'spare-part availability for {n} months after end of production', metric: 'spares' }
];

export const SDN_NAMES = [
  'Volga Trade Finance OOO', 'Kestrel Bay Shipping Ltd', 'Meridian Arms Trading FZE', 'Sable Ridge Holdings SA',
  'Orion Logistics Group', 'Petrova Export LLC', 'Caspian Metals DMCC', 'Amber Star General Trading'
];

export const LISTS = ['OFAC SDN', 'OFAC Consolidated Non-SDN', 'EU Consolidated', 'UN Security Council'];
