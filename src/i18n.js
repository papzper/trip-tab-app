// All on-screen text is Thai. Values the user types (trip / friend / item names)
// can be Thai or English -- they are never translated.

export const T = {
  brand: 'ทริปแท็บ',
  loading: 'กำลังโหลด…',

  // auth
  signInTitle: 'เข้าสู่ระบบ',
  signInSub: 'เข้าสู่ระบบเพื่อดูและจัดการทริปของคุณ',
  google: 'เข้าสู่ระบบด้วย Google',
  or: 'หรือ',
  emailPlaceholder: 'อีเมลของคุณ',
  sendLink: 'ส่งลิงก์เข้าสู่ระบบ',
  linkSent: 'ส่งลิงก์แล้ว เปิดอีเมลของคุณเพื่อเข้าสู่ระบบ',
  signOut: 'ออกจากระบบ',
  authError: 'เข้าสู่ระบบไม่สำเร็จ',

  // join
  joining: 'กำลังเข้าร่วมทริป…',
  joinError: 'เข้าร่วมทริปไม่สำเร็จ',
  backHome: 'กลับหน้าหลัก',

  // shell
  trips: 'ทริป',
  newTripName: 'ชื่อทริปใหม่',
  currency: 'สกุลเงิน',
  add: 'เพิ่ม',
  onlyOwnerCanCreate: 'มีเฉพาะทริปที่แชร์กับคุณ เจ้าของเท่านั้นที่สร้างทริปใหม่ได้',
  connOwner: 'คุณเป็นเจ้าของ — จัดการได้ทั้งหมด',
  connFriend: 'โหมดเพื่อน — ทำเครื่องหมายเฉพาะรายการของคุณได้',
  tagline: 'ออกเงินไปก่อน จดไว้ แล้วติ๊กเมื่อเพื่อนจ่ายคืน',
  selectTrip: 'เลือกทริป',
  noTripOwner: 'ยังไม่มีทริป สร้างทริปแรกของคุณทางด้านซ้าย',
  noTripFriend: 'ยังไม่มีทริปที่แชร์กับคุณ',

  // trip header
  copyLink: 'คัดลอกลิงก์เชิญ',
  rename: 'เปลี่ยนชื่อ',
  delTrip: 'ลบทริป',
  peopleCur: (n, cur) => `${n} คน · คิดเป็นสกุล ${cur}`,

  // tiles
  tOwedToYou: 'เพื่อนค้างคุณ',
  tYouOwe: 'คุณค้างอยู่',
  tFronted: 'คุณออกไปก่อน',
  tYourShare: 'ยอดของคุณทั้งหมด',
  tPaidBack: 'จ่ายคืนแล้ว',
  tYouPaidBack: 'คุณจ่ายคืนแล้ว',
  allSquare: 'ทุกคนเคลียร์แล้ว',
  acrossN: (n) => `จาก ${n} คน`,
  nItems: (n) => `${n} รายการ`,
  ofTotal: (s) => `จากทั้งหมด ${s}`,

  // net position (multi-payer)
  tNetOwedToYou: 'สุทธิ · เพื่อนค้างคุณ',
  tNetYouOwe: 'สุทธิ · คุณค้างเพื่อน',
  tAllClear: 'เคลียร์กันหมดแล้ว',
  tYouPaidTrip: 'คุณจ่ายในทริปนี้',
  tYourShareTotal: 'ยอดส่วนของคุณ',
  netAcross: (n) => (n === 0 ? 'ไม่มียอดค้าง' : `กับ ${n} คน`),

  // balances
  balancesTitle: 'ยอดคงค้าง',
  friends: 'เพื่อน',
  noFriends: 'เพิ่มเพื่อนร่วมทริป แล้วเริ่มบันทึกค่าใช้จ่าย',
  noBalances: 'ยังไม่มียอดค้างกับใคร',
  owedAmt: (m) => `ค้างอยู่ ${m}`,
  nameOwesYou: (n, amt) => `${n} ค้างคุณ ${amt}`,
  youOweName: (n, amt) => `คุณค้าง ${n} ${amt}`,
  settledWith: (n) => `เคลียร์กับ ${n}`,
  settledUp: 'เคลียร์แล้ว',
  noSharedItems: 'ยังไม่มีรายการร่วมกัน',
  backOf: (a, b) => `จ่ายแล้ว ${a} / ${b}`,
  markAllPaid: 'ทำเครื่องหมายว่าจ่ายครบ',
  undo: 'ย้อนกลับ',
  removeFriend: 'ลบเพื่อน',
  addFriend: 'เพิ่มเพื่อน',
  invitePending: 'ยังไม่ได้เชื่อมบัญชี',
  inviteLinked: 'เชื่อมบัญชีแล้ว',

  // items
  itemsTitle: 'รายการค่าใช้จ่าย',
  noItemsOwner: 'ยังไม่มีรายการ เพิ่มค่าใช้จ่ายแรกด้านล่าง',
  noItemsFriend: 'ยังไม่มีรายการในทริปนี้',
  splitWith: (n) => `หารกับ ${n} คน`,
  justYou: 'เฉพาะคุณ',
  you: 'คุณ',
  paidByOwner: (name) => `${name} ออกให้`,
  paidByYou: 'คุณจ่าย',
  paidByName: (n) => `${n} จ่าย`,
  chipPaidTitle: 'จ่ายแล้ว — คลิกเพื่อยกเลิก',
  chipUnpaidTitle: 'คลิกเมื่อจ่ายเงินแล้ว',
  chipLockedTitle: 'ทำเครื่องหมายได้เฉพาะคนนี้ ผู้จ่าย หรือเจ้าของทริป',
  markAllUnpaid: 'ทำเครื่องหมายว่ายังไม่จ่ายทั้งหมด',
  edit: 'แก้ไข',
  del: 'ลบ',

  // expense form
  addItemTitle: 'เพิ่มค่าใช้จ่าย',
  editItemTitle: 'แก้ไขรายการ',
  lblPaidBy: 'จ่ายโดย',
  lblWhat: 'รายการอะไร',
  lblAmount: 'จำนวนเงินรวม',
  lblDate: 'วันที่',
  lblIcon: 'ไอคอน',
  changeColor: 'เปลี่ยนสีของเพื่อนคนนี้',
  phWhat: 'มื้อเย็น, แท็กซี่, ตั๋ว…',
  whoShares: 'ใครร่วมหารบ้าง',
  splitLabel: 'แบ่ง',
  equally: 'เท่ากัน',
  customAmt: 'กำหนดเอง',
  remOk: '✓ ยอดรวมพอดี',
  remLeft: (m) => `ยังไม่ได้ปันส่วน ${m}`,
  remOver: (m) => `เกินยอดรวม ${m}`,
  addItemBtn: 'เพิ่มรายการ',
  saveChanges: 'บันทึกการแก้ไข',
  cancel: 'ยกเลิก',

  // toasts / errors
  tTripCreated: 'สร้างทริปแล้ว',
  tRenamed: 'เปลี่ยนชื่อแล้ว',
  tTripDeleted: 'ลบทริปแล้ว',
  tFriendAdded: (n) => `เพิ่ม ${n} แล้ว`,
  tFriendRemoved: 'ลบเพื่อนแล้ว',
  tItemAdded: 'เพิ่มรายการแล้ว',
  tItemUpdated: 'อัปเดตรายการแล้ว',
  tItemDeleted: 'ลบรายการแล้ว',
  tMarkedPaid: 'ทำเครื่องหมายจ่ายครบแล้ว',
  tReset: 'ตั้งกลับเป็นยังไม่จ่าย',
  tInviteCopied: 'คัดลอกลิงก์เชิญแล้ว — ส่งให้เพื่อนคนนี้',
  tCopyFail: 'คัดลอกไม่สำเร็จ',
  errGeneric: 'มีข้อผิดพลาด ลองใหม่อีกครั้ง',
  errNeedFields: 'กรอกรายการและจำนวนเงิน',
  errNeedPerson: 'เลือกอย่างน้อยหนึ่งคน',
  errCustomSum: 'ยอดที่กำหนดเองต้องรวมเท่ากับยอดรวม',
  errFriendUsed: 'นำเพื่อนออกจากรายการก่อน',

  // confirms / prompts
  confirmDelTrip: (n) => `ลบ “${n}” และรายการทั้งหมดหรือไม่?`,
  confirmDelItem: 'ลบรายการนี้หรือไม่?',
  promptRename: 'เปลี่ยนชื่อทริป',

  envMissing:
    'ยังไม่ได้ตั้งค่า Supabase — คัดลอก .env.example เป็น .env.local แล้วใส่ค่า URL กับ anon key จากนั้นรัน npm run dev ใหม่',

  // tabs
  tabExpenses: 'ค่าใช้จ่าย',
  tabPlan: 'แผนเที่ยว',

  // itinerary — days
  planIntro: 'ปักหมุดที่เที่ยวแยกตามวัน ช่วยกันวางแผนได้ทั้งทริป',
  daysTitle: 'วันเดินทาง',
  addDay: 'เพิ่มวัน',
  dayLabelPh: 'ชื่อวัน เช่น กรุงเทพฯ (ไม่ใส่ก็ได้)',
  noDays: 'ยังไม่มีวันเดินทาง เพิ่มวันแรกด้านบน',
  delDay: 'ลบวันนี้',
  editDay: 'แก้ไขวันที่',
  saveDayChanges: 'บันทึกวันที่',
  confirmDelDay: (label) => `ลบ “${label}” และหมุดทั้งหมดในวันนี้หรือไม่?`,
  dupDayDate: 'มีวันที่นี้อยู่แล้ว',

  // itinerary — pins
  searchPlacePh: 'ค้นหาสถานที่…',
  clickToAddPin: 'คลิกบนแผนที่เพื่อปักหมุด',
  addPinMode: 'ปักหมุดบนแผนที่',
  cancelAddPin: 'ยกเลิกการปักหมุด',
  pinNamePrompt: 'ชื่อสถานที่นี้',
  noPinsForDay: 'วันนี้ยังไม่มีหมุด ค้นหาหรือคลิกบนแผนที่เพื่อเพิ่ม',
  moveUp: 'ย้ายขึ้น',
  moveDown: 'ย้ายลง',
  pinMoreOptions: 'ตัวเลือกเพิ่มเติม',
  renamePin: 'แก้ไขชื่อ',
  duplicatePin: 'ทำสำเนา',
  deletePin: 'ลบหมุด',
  confirmDelPin: (n) => `ลบหมุด “${n}” หรือไม่?`,
  showAllDays: 'แสดงหมุดทุกวัน',
  selectDayFirst: 'เลือกวันก่อนปักหมุด',
  planSetupMissing:
    'ยังไม่ได้เปิดใช้ฟีเจอร์แผนเที่ยว — คัดลอก supabase/schema.sql ทั้งไฟล์ไปรันใน Supabase SQL Editor อีกครั้ง (ปลอดภัย รันซ้ำได้)',
  mapsKeyMissing:
    'ยังไม่ได้ตั้งค่า Google Maps — ใส่ VITE_GOOGLE_MAPS_API_KEY ใน .env.local แล้วรัน npm run dev ใหม่ (ดูขั้นตอนใน README)',
  planTablesMissing: 'ตารางแผนเที่ยวยังไม่พร้อมใช้งาน',
  tDayAdded: 'เพิ่มวันแล้ว',
  tDayUpdated: 'แก้ไขวันที่แล้ว',
  tDayDeleted: 'ลบวันแล้ว',
  tPinAdded: (n) => `ปักหมุด ${n} แล้ว`,
  tPinRenamed: 'แก้ไขชื่อแล้ว',
  tPinDeleted: 'ลบหมุดแล้ว'
}
