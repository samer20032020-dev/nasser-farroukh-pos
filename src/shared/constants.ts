export const APP_CONFIG = {
  appId: 'com.nasserfarroukh.pos',
  productName: 'Nasser Farroukh Auto Parts POS',
  defaultStoreName: 'ناصر فروخ لقطع غيار السيارات',
  dbFilename: 'nasserfarroukh_pos.db',
  storagePrefix: 'nf_pos_',
  invoicePrefix: 'INV',
  returnPrefix: 'RET',
  receiptPrefix: 'RCP',
  defaultCurrency: 'د.أ',
  defaultDecimals: 3,
  githubOwner: 'samer20032020-dev',
  githubRepo: 'nasser-farroukh-pos',
  tpkgAssetName: 'nasserfarroukh-update.tpkg',
  installerAssetName: 'NasserFarroukhPOS-Setup.exe',
  executableName: 'NasserFarroukhPOS.exe',
  defaultSyncRelayUrl: 'https://nasser-pos-sync.nasserfarroukh.workers.dev',
  lowStockThreshold: 2,
} as const;

export const PART_CATEGORIES = [
  'قطع محرك',
  'فرامل وهوبات',
  'عفشة وتعليق',
  'كهرباء وإشعال',
  'فلاتر وزيوت',
  'تكييف وتبريد',
  'هيكل وإكسسوارات',
  'بطاريات وإطارات',
  'قشاطات وبكرات',
  'خدمات وتركيب',
] as const;

export const PART_CONDITIONS = [
  { value: 'genuine', label: 'أصلي وكالة' },
  { value: 'oem', label: 'أصلي OEM' },
  { value: 'aftermarket', label: 'تجاري درجة أولى' },
  { value: 'used', label: 'مستعمل (تشليح)' },
] as const;

export const PART_UNITS = [
  'قطعة',
  'طقم',
  'علبة',
  'لتر',
  'زوج',
  'متر',
  'خدمة',
] as const;

export const CAR_MAKES = [
  'عام / متعدد',
  'تويوتا',
  'هيونداي',
  'كيا',
  'مرسيدس',
  'بي ام دبليو',
  'فولكس فاجن',
  'نيسان',
  'ميتسوبيشي',
  'هوندا',
  'شفروليه',
  'فورد',
  'أوبل',
  'رينو',
  'بيجو',
  'مازدا',
  'سوزوكي',
  'لكزس',
  'سكودا',
  'سيات',
] as const;

export const EXPENSE_CATEGORIES = [
  'إيجار المحل',
  'كهرباء ومياه وإنترنت',
  'رواتب ومكافآت',
  'شحن ونقل بضائع',
  'ضرائب ورسوم',
  'ضيافة ونظافة',
  'صيانة محل ومعدات',
  'تسويق وإعلانات',
  'مصاريف نثرية',
] as const;
