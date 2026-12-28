// A first guess at the icon from what the expense is called. Order matters:
// "น้ำมัน" (fuel) has to win over "น้ำ" (a drink), and "ยากินิคุ" (food) over "ยา".
const RULES = [
  ['⛽', ['น้ำมัน', 'ปั๊ม', 'fuel', 'gas station', 'ガソリン']],
  ['🅿️', ['จอดรถ', 'ที่จอด', 'parking', '駐車']],
  ['🚗', ['เช่ารถ', 'รถเช่า', 'rental car', 'car rental', 'ทางด่วน', 'toll']],
  ['🚕', ['แท็กซี่', 'taxi', 'grab', 'uber', 'bolt', 'タクシー']],
  ['🚆', ['รถไฟ', 'ชินคันเซ็น', 'shinkansen', 'jr', 'train', 'metro', 'subway', 'mrt', 'bts', 'suica', 'pasmo', 'icoca', '電車']],
  ['🚌', ['รถบัส', 'รถเมล์', 'bus', 'バス']],
  ['✈️', ['เครื่องบิน', 'สายการบิน', 'flight', 'airline', 'airasia', 'นกแอร์', 'การบินไทย']],
  ['⛴️', ['เรือ', 'ferry', 'boat']],
  ['🏨', ['โรงแรม', 'ที่พัก', 'ห้องพัก', 'hotel', 'hostel', 'airbnb', 'agoda', 'booking', 'ryokan', 'เรียวกัง']],
  ['☕', ['กาแฟ', 'คาเฟ่', 'cafe', 'café', 'coffee', 'starbucks', 'สตาร์บัคส์']],
  ['🍺', ['เบียร์', 'เหล้า', 'ไวน์', 'beer', 'bar', 'izakaya', 'อิซากายะ', 'สาเก']],
  ['🍩', ['ขนม', 'ของหวาน', 'ไอศกรีม', 'ไอติม', 'dessert', 'cake', 'เค้ก']],
  ['🛒', ['ซุปเปอร์', 'ซูเปอร์', 'เซเว่น', '7-11', '7-eleven', 'lawson', 'familymart', 'แฟมิลี่มาร์ท', 'ลอว์สัน', 'มินิมาร์ท', 'supermarket', 'ร้านสะดวกซื้อ', 'โลตัส', 'บิ๊กซี']],
  ['🎢', ['สวนสนุก', 'usj', 'disney', 'ดิสนีย์', 'universal']],
  ['🎟️', ['ตั๋ว', 'บัตรเข้า', 'ค่าเข้า', 'ticket', 'admission']],
  ['🛍️', ['ช้อป', 'ของฝาก', 'shopping', 'souvenir', 'uniqlo', 'ยูนิโคล่', 'donki', 'ดองกี้']],
  ['🎁', ['ของขวัญ', 'gift']],
  ['📶', ['ซิม', 'sim', 'esim', 'wifi', 'ไวไฟ', 'pocket wifi']],
  ['🍽️', ['ข้าว', 'อาหาร', 'มื้อ', 'กิน', 'ร้านอาหาร', 'บุฟเฟ่ต์', 'ชาบู', 'ปิ้งย่าง', 'ยากินิคุ', 'ราเมน', 'ซูชิ', 'หมูกระทะ', 'dinner', 'lunch', 'breakfast', 'brunch', 'restaurant', 'ramen', 'sushi', 'yakiniku', 'shabu']],
  ['💊', ['ยา', 'ร้านยา', 'pharmacy', 'drugstore', 'matsukiyo']],
  ['🥤', ['น้ำ', 'เครื่องดื่ม', 'ชานม', 'drink', 'juice']]
]

export function guessIcon(text) {
  const t = String(text || '').toLowerCase()
  if (!t.trim()) return null
  for (const [icon, words] of RULES) if (words.some((w) => t.includes(w))) return icon
  return null
}
