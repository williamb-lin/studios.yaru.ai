// Studio catalogue and booking rules. Shared by the server (prices are only ever taken
// from here) and the site (served at /api/config).
//
// PLACEHOLDERS: names, sizes, rates, gear and photos below are stand-ins until the real
// details for the four studios are confirmed.
// Floor plan (docs/floor-plan-podcast-rooms.jpg): the four podcast rooms open off a shared
// corridor; the common area in front of them is classroom 1701.

module.exports = {
  timeZone: "Asia/Bangkok", // UTC+7, no daylight saving
  openHour: 9, // first bookable start hour
  closeHour: 22, // studios close; last 1-hour slot starts at 21:00
  bookAheadDays: 60,
  minLeadMinutes: 60, // can't book a slot starting sooner than this
  maxHours: 13, // no real limit: a whole day, 09:00–22:00
  holdMinutes: 20, // a slot is held this long while the customer pays
  // Share of the total paid online at booking, as a NON-REFUNDABLE deposit. The balance is paid at the studio.
  // No-shows lose the slot (released to others) and the deposit; clients who can't make it can reschedule instead.
  depositRate: 0.5,
  lineOa: "@yaru", // Yaru LINE Official Account. Its rich menu has the "request tax invoice" button.
  // Booking add-ons, chosen and paid with the room. THB.
  // unit: "booking" = once per booking, "hour" = × booked hours, "each" = × quantity picked (qty lists the choices).
  // studiosOnly: offered for the 4 studios only. group: only one per group (the two edit tiers).
  // A room's `included: [ids]` makes those add-ons free in that room.
  // hidden: true takes an add-on off the site (and the server refuses it) without deleting it.
  // Market refs: research PDF 13 Nov 2026 + studio websites checked Dec 2026. Prices are proposals pending approval.
  // Behind-the-scenes photos are not an add-on: the studio shoots them at every session (portfolio) and sends them to the client.
  addons: [
    { id: "teleprompter", section: "kit", price: 500, unit: "booking", // JFC ฿500, Unlimited ฿500, Bangkok Podcast Studio ฿1,000/session
      name: { en: "Teleprompter", th: "เทเลพรอมป์เตอร์" },
      note: { en: "Read your script on camera. Send it to us before the day.", th: "จอบอกบทหน้ากล้อง ส่งสคริปต์มาก่อนวันอัด" } },
    { id: "camera", section: "kit", price: 500, unit: "hour", studiosOnly: true, // JFC ฿500/hr
      name: { en: "Camera", th: "กล้อง" },
      note: { en: "One camera, set up in your room before you arrive.", th: "กล้อง 1 ตัว ติดตั้งไว้ในห้องก่อนคุณมาถึง" } },
    { id: "mic", section: "kit", price: 300, unit: "hour", qty: [1, 2, 3, 4], studiosOnly: true, // JFC ฿300/hr
      name: { en: "Microphone", th: "ไมค์" },
      note: { en: "One mic per voice. Price is per mic.", th: "ไมค์ 1 ตัวต่อ 1 คน ราคาต่อไมค์" } },
    { id: "switching", section: "kit", price: 1500, unit: "booking", studiosOnly: true, // JFC ฿1,500; BPS/Unlimited live-mix tiers ฿6,900–7,990/hr
      name: { en: "Live switching", th: "สลับกล้องสด (Live switching)" },
      note: { en: "We cut between cameras while you record, so you leave with a finished mix. Needs at least 2 cameras (yours or ours).", th: "ตัดสลับกล้องระหว่างอัด กลับไปพร้อมไฟล์มิกซ์จบในวัน ต้องมีกล้องอย่างน้อย 2 ตัว (ของคุณหรือเช่าจากเรา)" } },
    { id: "edit", section: "post", group: "edit", price: 5000, unit: "booking", studiosOnly: true, // Unlimited ฿5,000 incl. teaser, JFC from ฿5,000
      name: { en: "Full episode edit", th: "ตัดต่อเต็มตอน" },
      note: { en: "Edited and ready to post, with a short intro teaser. 3–5 working days.", th: "ตัดต่อพร้อมลง พร้อมทีเซอร์เปิดตอน ส่งงานใน 3–5 วันทำการ" } },
    { id: "editPro", section: "post", group: "edit", price: 8000, unit: "booking", studiosOnly: true, // Insight ฿6,000–10,000/episode, BPS full editing ฿9,800/hr
      name: { en: "Premium episode edit", th: "ตัดต่อเต็มตอน แบบพรีเมียม" },
      note: { en: "Full edit plus colour grading, sound mix, subtitles and intro/outro.", th: "ตัดต่อเต็มตอน + เกรดสี มิกซ์เสียง ซับไตเติล อินโทร/เอาท์โทร" } },
    { id: "clips", section: "post", price: 800, unit: "each", qty: [3, 5, 10], studiosOnly: true, // ฿250–1,200/clip: JFC from ฿250, Unlimited ฿1,200 (min 3)
      name: { en: "Short clips for Reels / TikTok", th: "คลิปสั้นสำหรับ Reels / TikTok" },
      note: { en: "Vertical clips with captions, cut from your episode. Price is per clip.", th: "คลิปแนวตั้งพร้อมซับ ตัดจากตอนของคุณ ราคาต่อคลิป" } },
  ],
  // Saturday and Sunday studio bookings cost this much more per hour (rounded to ฿10).
  // From the Nov 2026 market research: recommend +20%; market is +20–30%, +฿2,000/hr or +฿6,000 a session.
  weekendUplift: 0.2,

  studios: [
    // Display numbers differ from ids (renumbered Dec 2026). Ids stay fixed so old bookings keep their room.
    {
      id: "s1", // floor plan: Podcast Room A (front left, by the entrance). See docs/floor-plan-podcast-rooms.jpg
      name: { en: "studio 1 · Silviu Technology", th: "สตูดิโอ 1 · Silviu Technology" },
      summary: {
        en: "A video podcast room for two on camera, with space for two crew.",
        th: "ห้องวิดีโอพอดแคสต์ สำหรับ 2 คนหน้ากล้อง และทีมงานอีก 2 คน",
      },
      capacity: 4, onCamera: 2, // total people = on camera + crew
      rate: 2900, // THB per hour. Highest of the four: best kit (cinema camera, teleprompter, RØDECaster Video)
      minHours: 1,
      photo: "/media/s1-glasses-d.webp",
      // Swipeable gallery on the card (first = cover). Placeholder angles from yaru-spaces-tour/stills.
      photos: ["/media/s1-new1.webp", "/media/s1-new2.webp", "/media/s1-new3.webp", "/media/s1-new4.webp", "/media/s1-new5.webp", "/media/s1-glasses-d.webp", "/media/studio-podcast.webp", "/media/s1-wide-a.webp"],
      alts: { en: ["Podcast studio with two cameras, a desk, softbox lights and a blue accent wall", "Studio desk with a monitor, RØDECaster Video switcher and laptop", "Close-up of the RØDECaster Video production switcher", "Sony mirrorless camera on a tripod, framing the podcast desk", "Wide view of the studio with a ring light, softboxes and the teleprompter desk", "Guest in glasses recording at the mic with red backlighting", "Guest speaking into a boom-arm podcast mic", "Guest seated on a sofa in front of a red curved wall"], th: ["สตูดิโอพอดแคสต์ พร้อมกล้อง 2 ตัว โต๊ะ ไฟซอฟต์บ็อกซ์ และผนังไฟสีน้ำเงิน", "โต๊ะในสตูดิโอ พร้อมจอมอนิเตอร์ สวิตเชอร์ RØDECaster Video และแล็ปท็อป", "ภาพใกล้ของสวิตเชอร์ RØDECaster Video", "กล้อง Sony มิเรอร์เลสบนขาตั้ง ถ่ายโต๊ะพอดแคสต์", "มุมกว้างของสตูดิโอ พร้อมไฟวงแหวน ไฟซอฟต์บ็อกซ์ และโต๊ะเทเลพรอมเตอร์", "แขกสวมแว่นกำลังบันทึกเสียงหน้าไมค์ ท่ามกลางไฟสีแดงด้านหลัง", "แขกกำลังพูดหน้าไมค์พอดแคสต์แบบแขนบูม", "แขกนั่งบนโซฟาหน้าผนังโค้งสีแดง"] },
    },
    {
      id: "s3", // floor plan: Podcast Room D (back left). See docs/floor-plan-podcast-rooms.jpg
      name: { en: "studio 2 · Greg Isenberg", th: "สตูดิโอ 2 · Greg Isenberg" },
      summary: {
        en: "A meeting-style room with an electric sit-stand desk and a wall screen. Good for interviews, panels and screen-share recordings.",
        th: "ห้องสไตล์ประชุม โต๊ะปรับระดับไฟฟ้าและจอติดผนัง เหมาะกับสัมภาษณ์ เสวนา และอัดคลิปแชร์หน้าจอ",
      },
      capacity: 4, onCamera: 2,
      rate: 1500,
      minHours: 1,
      photo: "/media/s3-room.webp",
      // Swipeable gallery on the card (first = cover). Placeholder angles from yaru-spaces-tour/stills.
      photos: ["/media/s3-room.webp", "/media/s3-mics.webp", "/media/studio-demo.webp", "/media/s3-4.webp"],
      alts: { en: ["Meeting-style studio with a white desk and red-backlit TV wall", "RØDE Wireless PRO mics on the white desk", "Host talking to camera at the desk with a laptop", "Guest recording an interview in front of the red set"], th: ["สตูดิโอสไตล์ห้องประชุม พร้อมโต๊ะสีขาวและผนังทีวีไฟสีแดง", "ไมค์ RØDE Wireless PRO บนโต๊ะสีขาว", "พิธีกรพูดหน้ากล้องที่โต๊ะ พร้อมแล็ปท็อป", "แขกกำลังบันทึกบทสัมภาษณ์หน้าฉากสีแดง"] },
    },
    {
      id: "s4", // floor plan: Podcast Room B (front right). See docs/floor-plan-podcast-rooms.jpg
      name: { en: "studio 3 · CatGPT", th: "สตูดิโอ 3 · CatGPT" },
      summary: {
        en: "A compact podcast room with an operator desk. Up to three on camera, with space for three crew.",
        th: "ห้องพอดแคสต์กะทัดรัดพร้อมโต๊ะคนคุม หน้ากล้องได้สูงสุด 3 คน และทีมงานอีก 3 คน",
      },
      capacity: 6, onCamera: 3,
      rate: 1800,
      minHours: 1,
      photo: "/media/studio-podcast-4.webp",
      // Swipeable gallery on the card (first = cover). Placeholder angles from yaru-spaces-tour/stills.
      photos: ["/media/s4-new1.webp", "/media/s4-new2.webp", "/media/s4-new3.webp", "/media/s4-new4.webp", "/media/s4-new5.webp", "/media/s4-new6.webp", "/media/studio-podcast-4.webp"],
      alts: { en: ["Round-table podcast studio with softbox lights and a glass wall", "DJI Osmo Pocket cameras and Shure mics on the round table", "Close-up of a DJI Osmo Pocket and a Shure podcast mic", "Studio with an editing desk, monitor, mixer and round table", "Audio mixer and monitor at the control desk", "Full view of the studio with lantern and red lights", "Host recording at a podcast mic with warm lighting"], th: ["สตูดิโอพอดแคสต์โต๊ะกลม พร้อมไฟซอฟต์บ็อกซ์และผนังกระจก", "กล้อง DJI Osmo Pocket และไมค์ Shure บนโต๊ะกลม", "ภาพใกล้ของกล้อง DJI Osmo Pocket และไมค์พอดแคสต์ Shure", "สตูดิโอพร้อมโต๊ะตัดต่อ จอมอนิเตอร์ มิกเซอร์ และโต๊ะกลม", "มิกเซอร์เสียงและจอมอนิเตอร์ที่โต๊ะควบคุม", "มุมเต็มของสตูดิโอ พร้อมไฟโคมและไฟสีแดง", "พิธีกรกำลังบันทึกเสียงหน้าไมค์พอดแคสต์ในแสงโทนอุ่น"] },
    },
    {
      id: "s2", // floor plan: Podcast Room C (back right). See docs/floor-plan-podcast-rooms.jpg
      name: { en: "studio 4 · Sabrina Ramonov", th: "สตูดิโอ 4 · Sabrina Ramonov" },
      summary: {
        en: "A lounge set with armchairs and an RGB backlit wall. Made for relaxed conversations.",
        th: "เซ็ตเลานจ์ อาร์มแชร์ กับผนังไฟ RGB เปลี่ยนสีได้ เหมาะกับบทสนทนาสบาย ๆ",
      },
      capacity: 6, onCamera: 3,
      rate: 2500,
      minHours: 1,
      photo: "/media/s2-4.webp",
      // Swipeable gallery on the card (first = cover). Placeholder angles from yaru-spaces-tour/stills.
      photos: ["/media/s2-new1.webp", "/media/s2-new2.webp", "/media/s2-new3.webp", "/media/s2-4.webp", "/media/s2-8.webp", "/media/s2-6.webp", "/media/studio-cozy.webp"],
      alts: { en: ["Lounge studio with red and black armchairs, two Shure mics and a TV", "Shure mics on the coffee table beside a red elephant mascot", "Red armchair and podcast mics, close-up", "Guest recording at the mic in the lounge studio", "Host recording with a laptop and boom mic", "Guest in a white jacket speaking at the mic", "Two presenters filming a horse-racing show on the set"], th: ["สตูดิโอสไตล์เลานจ์ พร้อมอาร์มแชร์สีแดงและดำ ไมค์ Shure 2 ตัว และทีวี", "ไมค์ Shure บนโต๊ะกลางข้างตุ๊กตาช้างสีแดง", "ภาพใกล้ของอาร์มแชร์สีแดงและไมค์พอดแคสต์", "แขกกำลังบันทึกเสียงหน้าไมค์ในสตูดิโอเลานจ์", "พิธีกรกำลังบันทึกเสียง พร้อมแล็ปท็อปและไมค์แขนบูม", "แขกในเสื้อแจ็กเก็ตสีขาวกำลังพูดหน้าไมค์", "พิธีกร 2 คนกำลังถ่ายรายการแข่งม้าในฉาก"] },
    },
  ],

  // Classrooms: shown in their own section as working space for production teams.
  // Not bookable online (enquire on LINE). PLACEHOLDERS: names, seat counts and features.
  // Photos from 20261127_YaruPresentation/Footage/Classroom Spaces (A026 R003/R005/R010, R017/R019/R022).
  classrooms: [
    {
      id: "c1",
      name: { en: "classroom 1701 · Ai Startup Fren", th: "ห้องเรียน 1701 · Ai Startup Fren" },
      summary: {
        en: "A long table and floor-to-ceiling city views. Made for meetings, workshops, talks and meetups, or for a crew to plan and review.",
        th: "โต๊ะยาวกับกระจกเต็มบานวิวเมือง เหมาะกับประชุม เวิร์กช็อป ทอล์ก และมีตอัป หรือให้ทีมวางแผนและรีวิวงาน",
      },
      capacity: 14,
      // Brightened copies (-lit) of the originals; city view first as the cover.
      rate: 1000, halfDay: 3500, fullDay: 6000, // THB, placeholders pending approval
      photos: ["/media/c1-1-lit.webp", "/media/c1-3-lit.webp", "/media/c1-2-lit.webp"],
      alts: { en: ["Classroom with 14 seats and floor-to-ceiling city views over Lumphini", "Long training table with a TV screen and city view", "Classroom table looking out over the Bangkok skyline"], th: ["ห้องเรียน 14 ที่นั่ง วิวเมืองแบบกระจกสูงจรดเพดาน มองเห็นลุมพินี", "โต๊ะอบรมยาว พร้อมจอทีวีและวิวเมือง", "โต๊ะในห้องเรียน มองออกไปเห็นเส้นขอบฟ้ากรุงเทพฯ"] },
      features: [
        { en: "Boardroom table", th: "โต๊ะประชุมยาว" },
        { en: "Wall screen with HDMI", th: "จอทีวีพร้อม HDMI" },
        { en: "City-view windows", th: "วิวเมืองเต็มบาน" },
      ],
    },
    {
      id: "c2",
      name: { en: "classroom 1702 · Nate B. Jones", th: "ห้องเรียน 1702 · Nate B. Jones" },
      summary: {
        en: "A private, bigger room for up to 20, with three wall screens and a sofa corner. Host an event, a get-together or a team day, or use it as base camp for a shoot.",
        th: "ห้องส่วนตัวขนาดใหญ่ รับได้ถึง 20 คน มีจอบนผนัง 3 จอและมุมโซฟา จัดอีเวนต์ งานสังสรรค์ หรือวันทำงานของทีม หรือใช้เป็นฐานของทีมในวันถ่ายก็ได้",
      },
      capacity: 20,
      // Priced above 1701: private, bigger, 3 screens, lounge corner.
      rate: 1500, halfDay: 5000, fullDay: 9000, // THB, placeholders pending approval
      photos: ["/media/c2-3.webp", "/media/c2-event-1.webp", "/media/c2-event-2.webp", "/media/c2-tl-0718.webp", "/media/c2-1.webp"], // c2-tl-0718: frame 01:00:07:18 of Resolve timeline "Hero v2 - stabilized" (R023). c2-event-1/2: IMG_3873 / IMG_3867, Vibe Coding BKK w/ Shahaf, 29 Sep 2025 (Drive 05 Exports/01 STILLS), approved by Will 17 Dec 2026
      alts: { en: ["Private classroom with a long table, red chairs and three screens", "Classroom 1702 packed for a Yaru Vibe Coding night", "Wide view of classroom 1702 full of guests with laptops at a Yaru event", "Classroom with a sofa corner and a long meeting table", "Long table with red chairs and city windows"], th: ["ห้องเรียนส่วนตัว พร้อมโต๊ะยาว เก้าอี้สีแดง และจอ 3 จอ", "ห้องเรียน 1702 ในคืน Vibe Coding ของ Yaru ที่คนเต็มห้อง", "มุมกว้างของห้องเรียน 1702 ที่เต็มไปด้วยผู้ร่วมงานพร้อมแล็ปท็อปในอีเวนต์ของ Yaru", "ห้องเรียนพร้อมมุมโซฟาและโต๊ะประชุมยาว", "โต๊ะยาวพร้อมเก้าอี้สีแดงและหน้าต่างวิวเมือง"] },
      features: [
        { en: "Private room", th: "ห้องส่วนตัว" },
        { en: "3 wall screens", th: "จอบนผนัง 3 จอ" },
        { en: "Sofa lounge corner", th: "มุมโซฟานั่งเล่น" },
        { en: "Seats 20 at one table", th: "โต๊ะเดียวนั่งได้ 20 คน" },
      ],
    },
    {
      id: "m1", // Glass-walled meeting room. Stills from Classroom Spaces A026R021 (3.4 s, 5.2 s, 7.4 s), lightly brightened.
      name: { en: "Meeting Room", th: "ห้องประชุม" },
      summary: {
        en: "A glass-walled board room with a wall screen. Right-sized for a client meeting, a pitch, an interview or a small get-together.",
        th: "ห้องประชุมผนังกระจก มีจอติดผนัง ขนาดพอดีสำหรับประชุมลูกค้า พิตช์งาน สัมภาษณ์ หรือนัดพบกลุ่มเล็ก",
      },
      capacity: 6,
      rate: 800, halfDay: 2800, fullDay: 5000, // THB, smallest room so the cheapest of the three
      photos: ["/media/m1-1.webp", "/media/m1-3-clean.webp"], // m1-3-clean: glass seam removed with AI (Seedream 5.5); original m1-3.jpg kept
      alts: { en: ["Glass meeting room for 6 with a red TV screen", "Meeting table with red chairs and a wall screen"], th: ["ห้องประชุมกระจกสำหรับ 6 คน พร้อมจอทีวีสีแดง", "โต๊ะประชุมพร้อมเก้าอี้สีแดงและจอติดผนัง"] },
      features: [
        { en: "Board table for 6", th: "โต๊ะประชุม 6 ที่นั่ง" },
        { en: "Wall screen with HDMI", th: "จอติดผนังพร้อม HDMI" },
        { en: "Glass walls, door closes", th: "ผนังกระจก ปิดประตูได้" },
      ],
    },
  ],

  // Additional services: listed in their own section, no set prices (quote on LINE).
  services: [
    {
      id: "catering",
      kicker: { en: "Food", th: "อาหาร" },
      name: { en: "Food & catering", th: "อาหารและเครื่องดื่ม" },
      summary: {
        en: "Coffee, snacks or a full lunch for your crew and guests, delivered to the room.",
        th: "กาแฟ ของว่าง หรืออาหารกลางวันสำหรับทีมและแขก จัดส่งถึงห้อง",
      },
    },
    {
      id: "audio-edit",
      kicker: { en: "Post-production", th: "โพสต์โปรดักชัน" },
      name: { en: "Audio editing", th: "ตัดต่อเสียง" },
      summary: {
        en: "We clean, level and edit your recording into a publish-ready episode.",
        th: "เราทำความสะอาดเสียง ปรับระดับ และตัดต่อให้พร้อมเผยแพร่",
      },
    },
    {
      id: "video-edit",
      kicker: { en: "Post-production", th: "โพสต์โปรดักชัน" },
      name: { en: "Video editing", th: "ตัดต่อวิดีโอ" },
      summary: {
        en: "Multi-camera edits, captions and short clips for social, cut from your session.",
        th: "ตัดต่อหลายกล้อง ใส่ซับ และทำคลิปสั้นสำหรับโซเชียล จากฟุตเทจในเซสชันของคุณ",
      },
    },
    {
      id: "assistant",
      kicker: { en: "On set", th: "ในกองถ่าย" },
      name: { en: "Production assistant", th: "ผู้ช่วยโปรดักชัน" },
      summary: {
        en: "An extra pair of hands on the day: set-up, cameras, guests and timing.",
        th: "ผู้ช่วยในวันถ่าย ดูแลการเซ็ตอัป กล้อง แขกรับเชิญ และเวลา",
      },
    },
  ],
};
