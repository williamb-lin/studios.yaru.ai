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
  maxHours: 8,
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
      name: { en: "Extra camera", th: "กล้องเพิ่ม" },
      note: { en: "One more angle on top of the room's cameras.", th: "เพิ่มอีก 1 มุมกล้องจากที่มีในห้อง" } },
    { id: "mic", section: "kit", price: 300, unit: "hour", qty: [1, 2], studiosOnly: true, // JFC ฿300/hr
      name: { en: "Extra microphone", th: "ไมค์เพิ่ม" },
      note: { en: "For a 3rd or 4th voice. Price is per mic.", th: "สำหรับคนที่ 3 หรือ 4 ราคาต่อไมค์" } },
    { id: "switching", section: "kit", price: 1500, unit: "booking", studiosOnly: true, // JFC ฿1,500; BPS/Unlimited live-mix tiers ฿6,900–7,990/hr
      name: { en: "Live switching", th: "สลับกล้องสด (Live switching)" },
      note: { en: "We cut between cameras while you record, so you leave with a finished mix.", th: "ตัดสลับกล้องระหว่างอัด กลับไปพร้อมไฟล์มิกซ์จบในวัน" } },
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
    {
      id: "s1", // floor plan: Podcast Room A (front left, by the entrance). See docs/floor-plan-podcast-rooms.jpg
      name: { en: "studio 1 · Silviu Technology", th: "สตูดิโอ 1 · Silviu Technology" },
      summary: {
        en: "A video podcast set with a teleprompter and live switching. Built for two on camera, plus an operator.",
        th: "เซ็ตวิดีโอพอดแคสต์พร้อมเทเลพรอมป์เตอร์และสลับกล้องสด สำหรับ 2 คนหน้ากล้อง และคนคุมอีก 1 คน",
      },
      capacity: 3,
      included: ["teleprompter", "switching"], // this set already has a teleprompter and a live switcher
      rate: 2900, // THB per hour. Highest of the four: best kit (cinema camera, teleprompter, RØDECaster Video)
      minHours: 1,
      photo: "/media/s1-glasses-d.webp",
      // Swipeable gallery on the card (first = cover). Placeholder angles from yaru-spaces-tour/stills.
      photos: ["/media/s1-new1.webp", "/media/s1-new2.webp", "/media/s1-new3.webp", "/media/s1-new4.webp", "/media/s1-new5.webp", "/media/s1-glasses-d.webp", "/media/studio-podcast.webp", "/media/s1-wide-a.webp"],
      features: [
        { en: "Sony cinema camera + teleprompter", th: "กล้อง Sony ซีเนม่า + เทเลพรอมป์เตอร์" },
        { en: "2 × Shure mics on boom arms", th: "ไมค์ Shure 2 ตัวบนแขนบูม" },
        { en: "RØDECaster Video + Mac mini", th: "RØDECaster Video + Mac mini" },
        { en: "Softboxes, ring light, RGB wall", th: "ซอฟต์บ็อกซ์ ริงไลต์ ผนังไฟ RGB" },
      ],
    },
    {
      id: "s2", // floor plan: Podcast Room C (back right). See docs/floor-plan-podcast-rooms.jpg
      name: { en: "studio 2 · Sabrina Ramonov", th: "สตูดิโอ 2 · Sabrina Ramonov" },
      summary: {
        en: "A lounge set with two armchairs and an RGB backlit wall. Made for relaxed one-on-one conversations.",
        th: "เซ็ตเลานจ์ อาร์มแชร์ 2 ตัว กับผนังไฟ RGB เปลี่ยนสีได้ เหมาะกับบทสนทนาสบาย ๆ แบบตัวต่อตัว",
      },
      capacity: 2,
      rate: 2500,
      minHours: 2,
      photo: "/media/s2-4.webp",
      // Swipeable gallery on the card (first = cover). Placeholder angles from yaru-spaces-tour/stills.
      photos: ["/media/s2-new1.webp", "/media/s2-new2.webp", "/media/s2-new3.webp", "/media/s2-4.webp", "/media/s2-8.webp", "/media/s2-6.webp", "/media/studio-cozy.webp"],
      features: [
        { en: "2 × Shure MV7+ mics", th: "ไมค์ Shure MV7+ 2 ตัว" },
        { en: "Two lounge armchairs", th: "อาร์มแชร์ 2 ตัว" },
        { en: "RGB backlit wall + TV", th: "ผนังไฟ RGB เปลี่ยนสีได้ พร้อมจอทีวี" },
        { en: "Warm wall lamps", th: "โคมไฟผนังโทนอุ่น" },
      ],
    },
    {
      id: "s3", // floor plan: Podcast Room D (back left). See docs/floor-plan-podcast-rooms.jpg
      name: { en: "studio 3 · Greg Isenberg", th: "สตูดิโอ 3 · Greg Isenberg" },
      summary: {
        en: "A meeting-style room with an electric sit-stand desk and a wall screen. Good for interviews, panels and screen-share recordings.",
        th: "ห้องสไตล์ประชุม โต๊ะปรับระดับไฟฟ้าและจอติดผนัง เหมาะกับสัมภาษณ์ เสวนา และอัดคลิปแชร์หน้าจอ",
      },
      capacity: 6,
      rate: 1500,
      minHours: 1,
      photo: "/media/s3-room.webp",
      // Swipeable gallery on the card (first = cover). Placeholder angles from yaru-spaces-tour/stills.
      photos: ["/media/s3-room.webp", "/media/s3-mics.webp", "/media/studio-demo.webp", "/media/s3-4.webp"],
      features: [
        { en: "RØDE Wireless PRO lav mics", th: "ไมค์หนีบ RØDE Wireless PRO" },
        { en: "Wall TV for screen share", th: "จอทีวีติดผนังสำหรับแชร์จอ" },
        { en: "Electric Sit Stand Desk", th: "โต๊ะปรับระดับไฟฟ้า นั่งหรือยืนได้" },
        { en: "RGB backlit wall", th: "ผนังไฟ RGB เปลี่ยนสีได้" },
      ],
    },
    {
      id: "s4", // floor plan: Podcast Room B (front right). See docs/floor-plan-podcast-rooms.jpg
      name: { en: "studio 4 · CatGPT", th: "สตูดิโอ 4 · CatGPT" },
      summary: {
        en: "A compact podcast set with an operator desk. Two cameras, two mics and a mixer, ready to roll.",
        th: "เซ็ตพอดแคสต์กะทัดรัดพร้อมโต๊ะคนคุม กล้อง 2 ตัว ไมค์ 2 ตัว และมิกเซอร์ พร้อมอัด",
      },
      capacity: 3,
      rate: 1800,
      minHours: 1,
      photo: "/media/studio-podcast-4.webp",
      // Swipeable gallery on the card (first = cover). Placeholder angles from yaru-spaces-tour/stills.
      photos: ["/media/s4-new1.webp", "/media/s4-new2.webp", "/media/s4-new3.webp", "/media/s4-new4.webp", "/media/s4-new5.webp", "/media/s4-new6.webp", "/media/studio-podcast-4.webp"],
      features: [
        { en: "2 × DJI Osmo Pocket 3", th: "กล้อง DJI Osmo Pocket 3 2 ตัว" },
        { en: "2 × Shure MV7+ mics + mixer", th: "ไมค์ Shure MV7+ 2 ตัว + มิกเซอร์" },
        { en: "Mac mini, monitor, AKG headphones", th: "Mac mini จอ และหูฟัง AKG" },
        { en: "Lantern key light + 2 RGB lights", th: "ไฟโคมลาเทิร์น + ไฟ RGB 2 ดวง" },
      ],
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
      photos: ["/media/c2-3.webp", "/media/c2-tl-0718.webp", "/media/c2-1.webp"], // c2-tl-0718: frame 01:00:07:18 of Resolve timeline "Hero v2 - stabilized" (R023)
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
