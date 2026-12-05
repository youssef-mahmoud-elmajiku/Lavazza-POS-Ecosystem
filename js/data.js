/**
 * Bon Lavazza - Official Data Store
 * All scraped products, prices, categories, and branch details.
 */

const BON_LAVAZZA_DATA = {
  brand: {
    name: "بن لفازا | LAVAZZA Coffee Store",
    tagline: "أفضل وأجود أنواع البن في الفيوم",
    subtagline: "4 فروع في خدمتك • توصيل فوري للبن والأدوات • أسعار خاصة للجملة والكافيهات",
    phoneSupport: "01012706862",
    whatsappOrders: "201018215013",
    whatsappWholesale: "201012706862",
    facebook: "https://www.facebook.com/share/1C1fCixvAo/?mibextid=wwXIfr",
    workingHours: "يومياً من 7:00 صباحاً حتى 2:00 بعد منتصف الليل"
  },

  branches: [
    {
      id: 1,
      code: "ring-road-1",
      num: "01",
      name: "فرع الدائري (دخلة ابشواي)",
      location: "الطريق الدائري - دخلة ابشواي السياحي - الفيوم",
      desc: "جلسات مريحة وتجهيز طازج لكافة طلبات البن والقهوة على الطريق السياحي",
      phone: "01012706862",
      mapUrl: "https://www.google.com/maps/search/?api=1&query=الطريق+الدائري+دخلة+ابشواي+السياحي+الفيوم",
      hours: "7:00 ص - 2:00 ص"
    },
    {
      id: 2,
      code: "ring-road-2",
      num: "02",
      name: "فرع الدائري (كريستال بلاس)",
      location: "الطريق الدائري - قبل قاعة كريستال بلاس - الفيوم",
      desc: "خدمة سريعة للسيارات وطلبات التيك أواي مع توفر جميع أنواع البن والأدوات",
      phone: "01018215013",
      mapUrl: "https://www.google.com/maps/search/?api=1&query=الطريق+الدائري+قاعة+كريستال+بلاس+الفيوم",
      hours: "7:00 ص - 2:00 ص"
    },
    {
      id: 3,
      code: "kayman",
      num: "03",
      name: "فرع الكيمان (شارع المدارس)",
      location: "الكيمان - أمام موقف سنهور - الفيوم",
      desc: "في قلب الحركة الحيوية بالكيمان، فنجان قهوتك المظبوط بانتظارك يومياً",
      phone: "01012706862",
      mapUrl: "https://www.google.com/maps/search/?api=1&query=الكيمان+موقف+سنهور+الفيوم",
      hours: "6:30 ص - 2:00 ص"
    },
    {
      id: 4,
      code: "damo",
      num: "04",
      name: "فرع دمو (أمام البريد)",
      location: "دمو - أمام البريد مباشرة - الفيوم",
      desc: "خدمة أهالي منطقة دمو والقرى المجاورة بأجود أنواع البن المطحون طازجاً",
      phone: "01018215013",
      mapUrl: "https://www.google.com/maps/search/?api=1&query=دمو+امام+البريد+الفيوم",
      hours: "7:00 ص - 1:30 ص"
    }
  ],

  // 18 Coffee Beans from original data
  beans: [
    {
      id: "lavazza-espresso",
      image: "assets/products/lavazza-espresso.webp",
      name: "لفازا اسبريسو ايطالي",
      roast: "إيطالي",
      roastLevel: "إيطالي",
      category: "espresso",
      badge: "الأكثر طلباً 👑",
      desc: "توليفة إيطالية أصلية ذات رغوة مخملية غنية ومذاق متوازن مع إيحاءات الشوكولاتة الداكنة والمكسرات المحمصة.",
      notes: ["شوكولاتة", "كريمة ذهبية", "قوام ثقيل"],
      prices: { quarter: 450, half: 900, kilo: 1800 }
    },
    {
      id: "al-ameed-kuwaiti-250",
      image: "assets/products/al-ameed-kuwaiti-250.webp",
      name: "العميد كويتي 250g",
      roast: "كويتي فاخر",
      roastLevel: "فاخر",
      category: "specialty",
      badge: "استيراد فاخر 🇰🇼",
      desc: "قهوة العميد الكويتية الأصلية بعبوتها الفاخرة، نكهة عربية غنية برائحة الهيل الفاخر والتحميص المتقن.",
      notes: ["هيل أصلي", "نكهة عربية", "عبوة محكمة"],
      prices: { quarter: 500, half: 1000, kilo: 2000 }
    },
    {
      id: "al-ameed-kuwaiti-kilo",
      image: "assets/products/al-ameed-kuwaiti-kilo.webp",
      name: "العميد كويتي بالكيلو",
      roast: "وسط + فاتح",
      roastLevel: "وسط",
      category: "specialty",
      badge: "توفير للكافيهات",
      desc: "بن العميد الكويتي الشهير بوزن الكيلو، مزيج متناغم بين التحميص الفاتح والوسط بنكهة خليجية كلاسيكية.",
      notes: ["مزيج متوازن", "رائحة زكية", "مثالي للمجالس"],
      prices: { quarter: 300, half: 600, kilo: 1200 }
    },
    {
      id: "colombian-coffee",
      image: "assets/products/colombian-coffee.webp",
      name: "بن كولومبي سوبريمو",
      roast: "وسط",
      roastLevel: "وسط",
      category: "origin",
      badge: "100% أرابيكا",
      desc: "حبوب أرابيكا كولومبية جبلية نقية ذات قوام حريري، حموضة متوازنة فاكهية خفيفة وإيحاءات الكراميل اللذيذ.",
      notes: ["كراميل", "حموضة متزنة", "أرابيكا صافية"],
      prices: { quarter: 240, half: 480, kilo: 960 }
    },
    {
      id: "arabica-medium",
      image: "assets/products/arabica-medium.webp",
      name: "أرابيكا وسط",
      roast: "وسط",
      roastLevel: "وسط",
      category: "origin",
      badge: "نقاء الحبة",
      desc: "حبوب أرابيكا نقية بتحميص وسط معتدل يبرز السكريات الطبيعية للبن ويمنحك فنجاناً صافياً برائحة ساحرة.",
      notes: ["حلاوة طبيعية", "قوام سلس", "كافيين متوازن"],
      prices: { quarter: 180, half: 360, kilo: 720 }
    },
    {
      id: "yemeni-coffee",
      image: "assets/products/yemeni-coffee.webp",
      name: "بن يمني مطري أصيل",
      roast: "فاتح + وسط",
      roastLevel: "وسط",
      category: "origin",
      badge: "تراث القهوة 🇾🇪",
      desc: "من مهد القهوة في مرتفعات اليمن، نكهة ترابية عميقة وإيحاءات التوابل والفواكه المجففة مع رغوة ذهبية رائعة.",
      notes: ["فواكه مجففة", "نكهة ترابية عريقة", "رغوة ممتازة"],
      prices: { quarter: 240, half: 480, kilo: 960 }
    },
    {
      id: "ethiopian-coffee",
      image: "assets/products/ethiopian-coffee.webp",
      name: "بن حبشي (إثيوبي)",
      roast: "فاتح",
      roastLevel: "فاتح",
      category: "origin",
      badge: "إيحاءات زهرية 🌸",
      desc: "البن الإثيوبي الأسطوري الشهير بإيحاءات الياسمين وزهور البرغموت مع لمسة حمضية منعشة لعشاق القهوة الفلتر والتركي الفاتح.",
      notes: ["حمضيات منعشة", "زهور", "تحميص فاتح نقي"],
      prices: { quarter: 170, half: 340, kilo: 680 }
    },
    {
      id: "al-ameed-light",
      image: "assets/products/al-ameed-light.webp",
      name: "العميد فاتح",
      roast: "فاتح",
      roastLevel: "فاتح",
      category: "blends",
      badge: "المذاق الكلاسيكي",
      desc: "تحميص فاتح على الطريقة الشامية الكلاسيكية، يمنحك فنجاناً فاتح اللون غنياً بالكافيين الطبيعي والنكهة الأصيلة.",
      notes: ["رغوة خفيفة", "كافيين عالي", "سلس المذاق"],
      prices: { quarter: 160, half: 320, kilo: 640 }
    },
    {
      id: "brazilian-santos",
      image: "assets/products/brazilian-santos.webp",
      name: "بن برازيلي سانتوس",
      roast: "فاتح",
      roastLevel: "فاتح",
      category: "origin",
      badge: "أساس التوليفات",
      desc: "حبوب سانتوس البرازيلية ذات المذاق الجوزي اللطيف والحموضة المنخفضة، مثالية لشربها مفردة أو كقاعدة للتوليفات.",
      notes: ["مكسرات محمصة", "حموضة منخفضة", "فنجان يومي"],
      prices: { quarter: 160, half: 320, kilo: 640 }
    },
    {
      id: "al-arees-coffee",
      image: "assets/products/al-arees-coffee.webp",
      name: "بن العريس الفاخر",
      roast: "فاتح محوج",
      roastLevel: "فاتح",
      category: "blends",
      badge: "توليفة المناسبات ✨",
      desc: "توليفة مميزة تجمع أفضل الحبوب مع خلطة حبهان ومستكة وزعفران لتكريم ضيوفك في أحلى المناسبات السعيدة.",
      notes: ["حبهان إضافي", "مستكة حرة", "عطر فواح"],
      prices: { quarter: 200, half: 400, kilo: 800 }
    },
    {
      id: "specialty-single-origin",
      image: "assets/products/specialty-single-origin.webp",
      name: "قهوة مختصة (Specialty)",
      roast: "فاتح احترافي",
      roastLevel: "فاتح",
      category: "specialty",
      badge: "تقييم 85+ نقطة 🏆",
      desc: "محصول مختص منتقى باليد حبة حبة، معالجة مجففة ذات حمضية معقدة وفاكهية راقية لمحترفي ومحبي التذوق الحسي.",
      notes: ["فواكه استوائية", "حموضة نظيفة", "مختص 100%"],
      prices: { quarter: 250, half: 500, kilo: 1000 }
    },
    {
      id: "special-blend",
      image: "assets/products/special-blend.webp",
      name: "توليفة سبيشل لفازا",
      roast: "فاتح",
      roastLevel: "فاتح",
      category: "blends",
      badge: "سر الصنعة",
      desc: "مزيج سري خاص ببن لفازا يجمع حلاوة الأرابيكا مع قوة الروبوستا المحبوبة برائحة تحبس الأنفاس.",
      notes: ["توليفة خاصة", "وش كثيف", "مذاق ثابت"],
      prices: { quarter: 150, half: 300, kilo: 600 }
    },
    {
      id: "store-blend",
      image: "assets/products/store-blend.webp",
      name: "توليفة المحل الخاصة",
      roast: "فاتح + وسط",
      roastLevel: "وسط",
      category: "blends",
      badge: "الأكثر مبيعاً يومياً",
      desc: "التوليفة التي صنعت شهرة فروعنا في الفيوم، مظبوطة بنسبة تحميص دقيقة تعطي طعماً رائعاً مع أو بدون سكر.",
      notes: ["توازن مثالي", "قوام غني", "قهوة كل يوم"],
      prices: { quarter: 130, half: 260, kilo: 520 }
    },
    {
      id: "the-king-dark",
      image: "assets/products/the-king-dark.webp",
      name: "الكينج غامق",
      roast: "غامق",
      roastLevel: "غامق",
      category: "blends",
      badge: "عشاق القوة 💪",
      desc: "تحميص فرنسي غامق مكثف يبرز المرارة المحببة مع زيوت عطرية ظاهرة على وجه الفنجان لمن يحب القهوة الثقيلة.",
      notes: ["مرارة محببة", "تحميص مكثف", "تركيز عالي"],
      prices: { quarter: 145, half: 290, kilo: 580 }
    },
    {
      id: "espresso-blend",
      image: "assets/products/espresso-blend.webp",
      name: "توليفة اسبريسو خاصة",
      roast: "اسبرسو",
      roastLevel: "اسبريسو",
      category: "espresso",
      badge: "كريما ذهبية ☕",
      desc: "مصممة خصيصاً لماكينات الإسبريسو المنزلية والتجارية وموكا بوت، تمنحك كريما ذهبية سميكة ومذاقاً غنياً لا ينسى.",
      notes: ["كريما ثقيلة", "مثالي للاتيه", "قوام مخملي"],
      prices: { quarter: 170, half: 340, kilo: 680 }
    },
    {
      id: "hazelnut-coffee",
      image: "assets/products/hazelnut-coffee.webp",
      name: "بن بندق طبيعي",
      roast: "بندق",
      roastLevel: "نكهات",
      category: "flavors",
      badge: "نكهة سويسرية 🌰",
      desc: "حبوب بن فاخرة مطعمة بنكهة البندق الطبيعي المحمص، تمنحك رائحة تجذب الحواس وطعماً حلواً دافئاً لا يقاوم.",
      notes: ["بندق محمص", "رائحة زكية", "مثالي بالحليب"],
      prices: { quarter: 150, half: 300, kilo: 600 }
    },
    {
      id: "french-coffee",
      image: "assets/products/french-coffee.webp",
      name: "بن فرنساوي (فرينش)",
      roast: "فرنساوي",
      roastLevel: "نكهات",
      category: "flavors",
      badge: "كريمر غني 🥛",
      desc: "خلطة القهوة الفرنسية الناعمة مع مبيض الحليب الطبيعي والكاكاو، سريعة التحضير وتمنحك كنزاً من الدفء والنعومة.",
      notes: ["قوام حليبي", "سلسة جداً", "عشاق القهوة الحلوة"],
      prices: { quarter: 125, half: 250, kilo: 500 }
    },
    {
      id: "lavazza-signature-blend",
      image: "assets/products/lavazza-signature-blend.webp",
      name: "توليفة لفازا ماستر",
      roast: "توليفة ممتازة",
      roastLevel: "توليفة",
      category: "blends",
      badge: "شعار البراند 🌟",
      desc: "درة تاج بن لفازا، تركيبة سرية من 4 سلالات بن عالمية مختارة لتمنحك التجربة الإيطالية الكاملة في فنجانك.",
      notes: ["نكهة معقدة", "ثبات عالي", "فخر لفازا"],
      prices: { quarter: 220, half: 440, kilo: 880 }
    }
  ],

  // 18 Coffee Tools (Available for delivery)
  tools: [
    { id: "tool-oka-small",
      image: "assets/products/tool-oka-small.webp", name: "اوكه صغير (ماكينة قهوة)", price: 300, category: "ماكينات أوكه", badge: "متاح دليفري 🚚", desc: "ماكينة قهوة تركي سريعة لتحضير الفنجان بوش مظبوط في دقيقة." },
    { id: "tool-oka-large",
      image: "assets/products/tool-oka-large.webp", name: "اوكه كبيره", price: 350, category: "ماكينات أوكه", badge: "سعة عائلية", desc: "سعة أكبر تناسب تحضير عدة فناجين قهوة في وقت واحد." },
    { id: "tool-oka-tap",
      image: "assets/products/tool-oka-tap.webp", name: "اوكه حنفيه استانلس", price: 450, category: "ماكينات أوكه", badge: "عملية وعصرية", desc: "مزودة بصنبور لصب القهوة بسلاسة دون هدر الوش." },
    { id: "tool-oka-2-taps",
      image: "assets/products/tool-oka-2-taps.webp", name: "اوكه 2 حنفيه دبل", price: 550, category: "ماكينات أوكه", badge: "للمكاتب والشركات", desc: "حنفيتان مزدوجتان لصب كوبين معاً بسرعة ودقة." },
    { id: "tool-oka-wood-handle",
      image: "assets/products/tool-oka-wood-handle.webp", name: "اوكه يد خشب كلاسيك", price: 500, category: "ماكينات أوكه", badge: "تصميم راقي", desc: "مقبض خشبي طبيعي معزول للحرارة وتصميم عتيق فخم." },
    { id: "tool-pot-light-2",
      image: "assets/products/tool-pot-light-2.webp", name: "كنكه خفيفه مقاس 2", price: 90, category: "كنك تحضير", badge: "عملية يومية", desc: "كنكة تحضير خفيفة وعملية لفنجانين قهوة تركي سريعة." },
    { id: "tool-pot-light-1",
      image: "assets/products/tool-pot-light-1.webp", name: "كنكه خفيفه مقاس 1", price: 80, category: "كنك تحضير", badge: "فنجان فردي", desc: "الحجم المثالي لتحضير فنجان قهوة منفرد سريع." },
    { id: "tool-pot-aluminum",
      image: "assets/products/tool-pot-aluminum.webp", name: "كنكه المونيوم اقتصادية", price: 25, category: "كنك تحضير", badge: "اقتصادي", desc: "كنكة ألمونيوم سريعة التوصيل للحرارة خفيفة الوزن." },
    { id: "tool-pot-heavy",
      image: "assets/products/tool-pot-heavy.webp", name: "كنكه محمله فاخرة", price: 140, category: "كنك تحضير", badge: "جدار سميك", desc: "خامة ثقيلة محملة لتوزيع متساوٍ للحرارة واستواء حبة البن بهدوء." },
    { id: "tool-pot-heavy-3",
      image: "assets/products/tool-pot-heavy-3.webp", name: "كنكه محمله مقاس 3", price: 170, category: "كنك تحضير", badge: "لثلاثة فناجين", desc: "كنكة محملة سميكة تكفي 3 فناجين بجودة تصنيع عالية." },
    { id: "tool-spirit-large",
      image: "assets/products/tool-spirit-large.webp", name: "سبرتايه كبيره استانلس", price: 300, category: "سبرتايات", badge: "عشاق الروقان", desc: "سبرتاية كلاسيكية بحجم كبير لنار هادئة تسوي فنجان القهوة على مهل." },
    { id: "tool-spirit-brass-large",
      image: "assets/products/tool-spirit-brass-large.webp", name: "سبرتايه نحاس كبير أصلي", price: 250, category: "سبرتايات", badge: "نحاس نقي 100%", desc: "نحاس أصفر أصلي محفور يدوياً لإضفاء طابع عربي شرقي فخم." },
    { id: "tool-spirit-brass-small",
      image: "assets/products/tool-spirit-brass-small.webp", name: "سبرتايه نحاس صغير أصلي", price: 200, category: "سبرتايات", badge: "نحاس أصيل", desc: "حجم صغير أنيق من النحاس الخالص مناسب للمكاتب والمنازل." },
    { id: "tool-spirit-colored",
      image: "assets/products/tool-spirit-colored.webp", name: "سبرتايه ملونه ديكور", price: 100, category: "سبرتايات", badge: "ألوان مبهجة", desc: "سبرتاية بألوان عصرية جذابة تضيف لمسة جمالية لركن القهوة." },
    { id: "tool-spirit-lavazza-small",
      image: "assets/products/tool-spirit-lavazza-small.webp", name: "سبرتايه لفازا صغير براند", price: 450, category: "سبرتايات", badge: "حصرية لبن لفازا ⭐", desc: "إصدار حصري مميز يحمل شعار لفازا، أداء احترافي فائق." },
    { id: "tool-spirit-lavazza-large",
      image: "assets/products/tool-spirit-lavazza-large.webp", name: "سبرتايه لفازا كبير براند", price: 650, category: "سبرتايات", badge: "VIP الإصدار الذهبي", desc: "سبرتاية لفازا الحجم الكبير الفاخر مع قاعدة معزولة وملمس ملكي." },
    { id: "tool-spirit-glass",
      image: "assets/products/tool-spirit-glass.webp", name: "سبرتايه زجاج حراري بيركس", price: 400, category: "سبرتايات", badge: "زجاج مقاوم للحرارة", desc: "تصميم عصري شفاف من الزجاج المقاوم للحرارة لمشاهدة الشعلة بوضوح." },
    { id: "tool-spirit-safia",
      image: "assets/products/tool-spirit-safia.webp", name: "سبرتايه سفيه ملكية", price: 750, category: "سبرتايات", badge: "القطعة الملكية 👑", desc: "أعلى فئة من السبرتايات الفاخرة المطعمة بنقوش دقيقة وتثبيت أمان متكامل." }
  ],

  // 11 In-store Menu Categories (150+ items)
  menuCategories: [
    {
      id: "hot-coffee",
      name: "القهوة الساخنة",
      icon: "☕",
      count: 38,
      desc: "أشهى فناجين القهوة التركية، الإيطالية، الإسبريسو والشوكولاتة الساخنة المحضرة طازجة",
      items: [
        { name: "قهوة لفازا تركي", price: 30, tag: "Signature" },
        { name: "قهوة العميد الكويتي", price: 30, tag: "كلاسيك" },
        { name: "موكا دارك", price: 60, tag: "شوكولاتة داكنة" },
        { name: "هوت شوكليت كيندر", price: 60, tag: "مميز" },
        { name: "كافي مكس حليب", price: 35, tag: "كريمي" },
        { name: "قهوة لفازا تركي دبل", price: 35, tag: "دبل شوت" },
        { name: "قهوة شيشة تفاح", price: 25, tag: "نكهة مميزة" },
        { name: "موكا وايت", price: 60, tag: "شوكولاتة بيضاء" },
        { name: "سحلب بلدي", price: 35, tag: "دافئ" },
        { name: "كافي مكس بدون حليب", price: 25, tag: "خفيف" },
        { name: "قهوة تركي اسبيشال", price: 20, tag: "سبيشال" },
        { name: "قهوة بشكولاته قطع", price: 35, tag: "قطع شوكولا" },
        { name: "لاتيه إيطالي", price: 50, tag: "حليب ناعم" },
        { name: "سحلب مكسرات فاخر", price: 40, tag: "غني بالمكسرات" },
        { name: "قهوة تركي اسبيشال دبل", price: 25, tag: "دبل" },
        { name: "قهوة فرنساوي", price: 35, tag: "بحليب" },
        { name: "فلات وايت", price: 35, tag: "قوام حريري" },
        { name: "قهوة نوتيلا", price: 35, tag: "نوتيلا أصلية" },
        { name: "قهوة تركي يمني/كولومبي", price: 30, tag: "سلالة فاخرة" },
        { name: "قهوة بندق", price: 35, tag: "بندق طبيعي" },
        { name: "امريكان كوفي", price: 40, tag: "أمريكانو" },
        { name: "قهوة بندق L (حجم كبير)", price: 45, tag: "حجم كبير" },
        { name: "قهوة اسبريسو سينجل", price: 25, tag: "شوت صافي" },
        { name: "قهوة ميكس بندق شيكو لاته", price: 50, tag: "ميكس غني" },
        { name: "امريكان كوفي بلاك", price: 30, tag: "بلاك" },
        { name: "قهوة فرنساوي L (كبير)", price: 45, tag: "حجم كبير" },
        { name: "قهوة اسبريسو دبل", price: 35, tag: "دبل إسبريسو" },
        { name: "نسكافيه حليب", price: 40, tag: "كلاسيك" },
        { name: "هوت شوكليت كلاسيك", price: 50, tag: "كاكاو فاخر" },
        { name: "لاتيه L (حجم كبير)", price: 45, tag: "حجم كبير" },
        { name: "قهوة ميكاتو", price: 35, tag: "رغوة حليب" },
        { name: "نسكافيه بلاك", price: 30, tag: "بدون سكر" },
        { name: "هوت شوكليت نوتيلا", price: 60, tag: "نوتيلا دافئة" },
        { name: "كابتشينو L (حجم كبير)", price: 45, tag: "حجم كبير" },
        { name: "قهوة ميكاتو دبل", price: 45, tag: "دبل ميكاتو" },
        { name: "كابتشينو إيطالي", price: 50, tag: "رغوة كثيفة" },
        { name: "هوت اوريو", price: 70, tag: "بسكويت أوريو" },
        { name: "قهوة اريبيكا صافية", price: 20, tag: "أرابيكا" }
      ]
    },
    {
      id: "ice-coffee",
      name: "آيس كوفي",
      icon: "🧊",
      count: 6,
      desc: "قهوة مثلجة منعشة محضرة بأجود الإسبريسو والثلج الصافي",
      items: [
        { name: "آيس كوفي كلاسيك", price: 65, tag: "منعش" },
        { name: "آيس كوفي فليفر (نكهات)", price: 65, tag: "كراميل / فانيلا" },
        { name: "فريتشينو كلاسيك", price: 80, tag: "مكثف" },
        { name: "فريتشينو فليفر", price: 65, tag: "نكهتك المفضلة" },
        { name: "فريتشينو موكا شوكليت", price: 80, tag: "شوكولاتة مثلجة" },
        { name: "سبانش لاتيه بارد", price: 85, tag: "حليب مكثف ومميز" }
      ]
    },
    {
      id: "mojito",
      name: "موخيتو",
      icon: "🍹",
      count: 9,
      desc: "موخيتو منعش بالنعناع والليمون مع أروع النكهات العالمية",
      items: [
        { name: "موخيتو هامر هيد", price: 80, tag: "طاقة وانتعاش" },
        { name: "موخيتو ريدبول كلاسيك", price: 80, tag: "ريدبول أصلي" },
        { name: "موخيتو ريدبول بطيخ", price: 80, tag: "صيفي رائع" },
        { name: "موخيتو بلو بيري (توت أزرق)", price: 80, tag: "بلوبيري" },
        { name: "موخيتو كيوي", price: 80, tag: "كيوي طبيعي" },
        { name: "موخيتو ميكس بيري", price: 80, tag: "توت مشكل" },
        { name: "موخيتو فراولة", price: 80, tag: "فراولة طازجة" },
        { name: "موخيتو اناناس", price: 80, tag: "أناناس استوائي" },
        { name: "موخيتو كلاسيك ليمون ونعناع", price: 55, tag: "ليمون نعناع وسودا" }
      ]
    },
    {
      id: "smoothie",
      name: "سموزي",
      icon: "🍓",
      count: 9,
      desc: "سموزي فواكه طبيعية مثلجة بخلطات منعشة غنية بالفيتامينات",
      items: [
        { name: "سموزي ميكس توت", price: 60, tag: "توت مشكل" },
        { name: "سموزي مانجو", price: 50, tag: "مانجو طبيعي" },
        { name: "سموزي توت أحمر", price: 50, tag: "توت غني" },
        { name: "سموزي بطيخ", price: 50, tag: "بطيخ مثلج" },
        { name: "سموزي كيوي", price: 65, tag: "كيوي مثلج" },
        { name: "سموزي جوافه", price: 50, tag: "جوافة مصرية" },
        { name: "سموزي فراولة", price: 50, tag: "فراولة فريش" },
        { name: "سموزي ليمون نعناع", price: 50, tag: "انتعاش فائق" },
        { name: "سموزي ليمون صافي", price: 30, tag: "طبيعي" }
      ]
    },
    {
      id: "milkshake",
      name: "ميلك شيك",
      icon: "🥤",
      count: 9,
      desc: "ميلك شيك كثيف وغني بالآيس كريم الفاخر والصلصات العالمية",
      items: [
        { name: "ميلك شيك شوكليت", price: 50, tag: "شوكولاتة بلجيكية" },
        { name: "ميلك شيك فانيليا", price: 50, tag: "فانيليا مدغشقر" },
        { name: "ميلك شيك مانجو", price: 50, tag: "مانجو طبيعي" },
        { name: "ميلك شيك فراولة", price: 50, tag: "فراولة كريمية" },
        { name: "ميلك شيك موز", price: 50, tag: "موز بالحليب" },
        { name: "ميلك شيك بلو بيري", price: 55, tag: "بلوبيري غني" },
        { name: "ميلك شيك اوريو", price: 60, tag: "قطع أوريو مقرمشة" },
        { name: "ميلك شيك نوتيلا", price: 60, tag: "نوتيلا إيطالية" },
        { name: "ميلك شيك لوتس", price: 65, tag: "بسكويت وزبدة لوتس" }
      ]
    },
    {
      id: "yogurt",
      name: "زبادي مثلج",
      icon: "🥣",
      count: 9,
      desc: "زبادي طبيعي صحي مخفوق مع الفواكه والعسل الصافي",
      items: [
        { name: "زبادي توت", price: 55, tag: "صحي ولذيذ" },
        { name: "زبادي فراولة", price: 55, tag: "فراولة فريش" },
        { name: "زبادي عسل نحل جبلي", price: 50, tag: "عسل طبيعي" },
        { name: "زبادي مانجو", price: 55, tag: "مانجو غنية" },
        { name: "زبادي بلوبيري", price: 55, tag: "توت أزرق" },
        { name: "زبادي خوخ", price: 55, tag: "خوخ طازج" },
        { name: "زبادي ميكس بيري", price: 60, tag: "تشكيلة توت" },
        { name: "زبادي باشون فروت", price: 55, tag: "باشون استوائي" },
        { name: "زبادي راس بيري", price: 55, tag: "توت بري" }
      ]
    },
    {
      id: "fresh-juice",
      name: "عصائر طبيعية",
      icon: "🍊",
      count: 12,
      desc: "عصائر فواكه طازجة 100% معصورة يومياً بدون مواد حافظة",
      items: [
        { name: "عصير ليمون نعناع فريش", price: 30, tag: "الأكثر طلباً" },
        { name: "عصير افوكادو بالعسل والمكسرات", price: 120, tag: "طاقة ومكسرات" },
        { name: "عصير مانجو خوخ كوكتيل", price: 80, tag: "كوكتيل صيفي" },
        { name: "عصير كيوي طبيعي", price: 75, tag: "فيتامين C" },
        { name: "عصير مانجو كيوي", price: 100, tag: "ميكس ملكي" },
        { name: "عصير مانجو فريش", price: 50, tag: "مانجو صافي" },
        { name: "عصير فراولة طبيعي", price: 50, tag: "فراولة طازجة" },
        { name: "عصير جوافة بالحليب", price: 50, tag: "جوافة مصرية" },
        { name: "عصير موز بحليب وعسل", price: 50, tag: "طاقة يومية" },
        { name: "عصير بطيخ فريش", price: 50, tag: "منعش جداً" },
        { name: "عصير فلوريدا كوكتيل", price: 70, tag: "كوكتيل طبقات" },
        { name: "عصير ليمون طبيعي", price: 25, tag: "حمضيات نقية" }
      ]
    },
    {
      id: "dates-honey",
      name: "تمور وعسل وزيوت",
      icon: "🍯",
      count: 27,
      desc: "أجود التمور السعودية والمصرية، وعسل النحل الطبيعي وزيوت حبة البركة",
      items: [
        { name: "تمر خلاص القصيم فاخر", price: 150, tag: "سعودي أصلي" },
        { name: "تمر سكرى ملكي", price: 180, tag: "سكري القصيم" },
        { name: "تمر الشروق محشو لوز", price: 140, tag: "محشو لوز" },
        { name: "تمر الشروق محشو كاجو", price: 150, tag: "محشو كاجو" },
        { name: "تمر كاجو ولوز مشكل", price: 170, tag: "مكسرات فاخرة" },
        { name: "تمر النور عبوة فردية", price: 5, tag: "سريع" },
        { name: "تمر الشروق عبوة ميني", price: 10, tag: "سناكس" },
        { name: "تمر النور 2 كيلو عائلي", price: 160, tag: "توفير عائلي" },
        { name: "تمر النور 1 كيلو", price: 75, tag: "عبوة 1 كجم" },
        { name: "تمر النور نصف كيلو", price: 60, tag: "عبوة 500 جم" },
        { name: "تمر النور مغطى بالشوكولاتة", price: 5, tag: "شوكولاتة" },
        { name: "تمر محشو لوز قطعتين", price: 3, tag: "ميني" },
        { name: "تمر بالمكسرات المشكلة", price: 15, tag: "مكسرات" },
        { name: "تمر الخليل بالسمسم المحمص", price: 10, tag: "سمسم بلدي" },
        { name: "تمر الخليل محشو لوز", price: 15, tag: "لوز مقرمش" },
        { name: "لوز النور عبوة صغيرة", price: 75, tag: "لوز نيء" },
        { name: "معمول ابو عوف بالتمر", price: 10, tag: "أبو عوف" },
        { name: "معمول كبير فاخر", price: 10, tag: "طازج" },
        { name: "عسل نحل سادة 2 كيلو", price: 260, tag: "نحل طبيعي 2 كجم" },
        { name: "عسل نحل سادة نصف كيلو", price: 70, tag: "عبوة نصف كجم" },
        { name: "عسل رحيق الأزهار 1 كيلو", price: 130, tag: "رحيق طبيعي" },
        { name: "عسل رحيق الأزهار نصف كيلو", price: 70, tag: "رحيق 500 جم" },
        { name: "عسل بالمكسرات حجم صغير", price: 120, tag: "مكسرات غنية" },
        { name: "عسل بالمكسرات حجم كبير", price: 150, tag: "فاخر" },
        { name: "عسل نحل صقر جبلي نقي", price: 560, tag: "جبلي علاجي نقي" },
        { name: "زيت طبيعي نقي 1/8 لتر", price: 90, tag: "طبيعي" },
        { name: "زيت طبيعي نقي 1/4 لتر", price: 140, tag: "معصور على البارد" }
      ]
    },
    {
      id: "tea-herbal",
      name: "شاي وأعشاب",
      icon: "🍵",
      count: 8,
      desc: "شاي أسود وأخضر وأعشاب طبيعية مهدئة ومشروبات دافئة",
      items: [
        { name: "كوب شاي أحمر مصري أصيل", price: 10, tag: "شاي مظبوط" },
        { name: "مشروب يانسون دافئ", price: 15, tag: "أعشاب طبيعية" },
        { name: "كركديه أسواني سخن", price: 15, tag: "كركديه بلدي" },
        { name: "شاي أخضر نقي بالنعناع", price: 15, tag: "مضاد أكسدة" },
        { name: "نعناع أخضر بلدي فريش", price: 15, tag: "نعناع طبيعي" },
        { name: "شاي بلبن (حليب)", price: 30, tag: "بحليب بلدي" },
        { name: "هوت سيدر (تفاح وقرفة)", price: 40, tag: "شتاء دافئ" },
        { name: "مشروب أعشاب ميكس ملين", price: 15, tag: "أعشاب صحية" }
      ]
    },
    {
      id: "snacks",
      name: "سناكس وشاي جاف",
      icon: "🍫",
      count: 25,
      desc: "تشكيلة مقرمشات وشوكولاتة وكيك وبكجات شاي الغزالين وأحمد تي",
      items: [
        { name: "طبق مكسرات مشكلة فاخرة", price: 60, tag: "كاجو وفستق ولوز" },
        { name: "كيك دور فاخر", price: 15, tag: "كيك شوكولا" },
        { name: "بسكويت اكشن", price: 10, tag: "مقرمش" },
        { name: "بسكويت رولانا ويفر", price: 10, tag: "ويفر" },
        { name: "ماكس وان سناكس", price: 5, tag: "سريع" },
        { name: "بسكويت شاي كلاسيك", price: 10, tag: "للغمس" },
        { name: "لمبادا شوكولاتة 5", price: 5, tag: "لمبادا" },
        { name: "لمبادا حلوه حجم كبير", price: 15, tag: "ويفر كبير" },
        { name: "لمبادا 10", price: 10, tag: "شوكولا" },
        { name: "شوكولاتة كوفرتينا", price: 15, tag: "كوفرتينا" },
        { name: "بسكويت شوجر", price: 5, tag: "سناك خفيف" },
        { name: "كرواسون مولتو", price: 10, tag: "محشو شوكولا" },
        { name: "كيك روز", price: 10, tag: "فانيلا" },
        { name: "سناك جولد", price: 5, tag: "مقرمشات" },
        { name: "شوكولاتة ترند", price: 25, tag: "ترند جديد" },
        { name: "كيك شاتو شوكولاتة", price: 25, tag: "شاتو غني" },
        { name: "ويفر كرانشي", price: 10, tag: "مقرمش" },
        { name: "باتيه يامي جبنة/شوكولا", price: 15, tag: "باتيه طري" },
        { name: "كيك سويس رول", price: 10, tag: "رول كريمة" },
        { name: "كيس شيبسي مقرمش", price: 10, tag: "نكهات متنوعة" },
        { name: "علبة مناديل سحب فاخرة", price: 25, tag: "مناديل" },
        { name: "باكيت منديل جيب", price: 3, tag: "جيب" },
        { name: "عبوة شاي الغزلين سيلاني أصلي", price: 130, tag: "سيلاني نقي 100%" },
        { name: "باكيت شاي الغزلين فتلة", price: 150, tag: "أكياس فتلة" },
        { name: "عبوة شاي أحمد تي إنجليزي", price: 150, tag: "Ahmad Tea فاخر" }
      ]
    },
    {
      id: "soft-drinks",
      name: "مشروبات غازية ومياه",
      icon: "🥤",
      count: 15,
      desc: "مشروبات غازية مثلجة ومشروبات طاقة ومياه معدنية نقية",
      items: [
        { name: "مشروب توست غازي", price: 20, tag: "بارد" },
        { name: "بيبسي كانز مثلج", price: 20, tag: "كانز 330 مل" },
        { name: "كودرد مشروب طاقة كبير", price: 90, tag: "حجم كبير" },
        { name: "شويبس جولد / ليمون", price: 25, tag: "نكهات شويبس" },
        { name: "كودرد مشروب طاقة صغير", price: 60, tag: "حجم قياسي" },
        { name: "فيروز تفاح وشعير", price: 25, tag: "شعير منعش" },
        { name: "عصير راني حبيبات", price: 25, tag: "قطع فواكه" },
        { name: "حليب جهينة نكهات", price: 15, tag: "جهينة" },
        { name: "ستينج مشروب طاقة", price: 20, tag: "Sting أحمر" },
        { name: "بيريل كانز شعير", price: 25, tag: "شعير صافي" },
        { name: "فيوري مشروب طاقة", price: 25, tag: "Fury" },
        { name: "في كولا وطنية", price: 25, tag: "V Cola" },
        { name: "ريد بول مشروب طاقة أصلي", price: 60, tag: "Red Bull الأصلي" },
        { name: "زجاجة مياه معدنية طبيعية", price: 10, tag: "مياه نقية" },
        { name: "كوب ثلج كريستال", price: 5, tag: "ثلج نقي" }
      ]
    }
  ],

  // Grinding types for coffee orders
  grindOptions: [
    { id: "whole-beans", name: "حبوب كاملة (بدون طحن)", desc: "لعشاق الطحن المنزلي الفريش" },
    { id: "turkish-fine", name: "طحنة تركي ناعمة (مع كولومبي/يمني)", desc: "ناعمة جداً مع وش كريمي للكنكة" },
    { id: "espresso-medium",
      image: "assets/products/espresso-medium.webp", name: "طحنة اسبريسو وموكا بوت", desc: "متوسطة النعومة لماكينات الإسبريسو" },
    { id: "filter-coarse", name: "طحنة فلتر / فرنش بريس / V60", desc: "خشنة للاستخلاص البطيء والنقي" }
  ],

  // Seasoning / Add-in preferences for Turkish Coffee
  seasoningOptions: [
    { id: "plain", name: "سادة بدون إضافات" },
    { id: "light-cardamom", name: "محوج حبهان خفيف" },
    { id: "medium-cardamom", name: "محوج حبهان مظبوط" },
    { id: "heavy-cardamom", name: "محوج حبهان زيادة + مستكة" }
  ]
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = BON_LAVAZZA_DATA;
}
