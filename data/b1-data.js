(() => {
  const pad3 = (n) => String(n).padStart(3, "0");

  function makeAssets(testId) {
    const base = 18 + (testId - 1) * 11;
    const p10 = pad3(base + 10);
    return {
      readingPages: {
        1: [`b1/book/p${pad3(base + 0)}.webp`],
        2: [`b1/book/p${pad3(base + 1)}.webp`],
        3: [`b1/book/p${pad3(base + 2)}.webp`],
        4: [`b1/book/p${pad3(base + 3)}.webp`],
        5: [`b1/book/p${pad3(base + 4)}.webp`],
      },
      listeningPages: {
        1: [`b1/book/p${pad3(base + 7)}.webp`, `b1/book/p${pad3(base + 8)}.webp`],
        2: [`b1/book/p${pad3(base + 9)}.webp`],
        3: [`b1/book/p${p10}-p3.webp`],
        4: [`b1/book/p${p10}-p4.webp`],
      },
      listeningAudio: {
        1: `b1/audio/t${testId}-p1.mp3`,
        2: `b1/audio/t${testId}-p2.mp3`,
        3: `b1/audio/t${testId}-p3.mp3`,
        4: `b1/audio/t${testId}-p4.mp3`,
      },
      writing: {
        promptPage: `b1/book/p${pad3(base + 6)}.webp`,
        sampleLetter: `b1/letters/test-${testId}.webp`,
      },
    };
  }

  // Official Answer Keys from "THẦY GỞI đáp án nghe+ đọc T10.pdf" (Succeed in Cambridge PET Tests 1–10)
  const RAW_TESTS = [
    {
      id: 1,
      reading: {
        1: ["C", "B", "C", "A", "B"],
        2: ["C", "H", "A", "F", "B"],
        3: ["B", "A", "B", "A", "B", "A", "A", "B", "A", "B"],
        4: ["C", "A", "B", "A", "A"],
        5: ["B", "D", "B", "A", "B", "C", "C", "A", "D", "A"],
      },
      listening: {
        1: ["C", "B", "C", "A", "B", "A", "A"],
        2: ["B", "B", "C", "A", "C", "C"],
        3: ["19th century", "1975", "attic", "dining room", "lawyer", "horse riding"],
        4: ["YES", "NO", "YES", "NO", "NO", "YES"],
      },
    },
    {
      id: 2,
      reading: {
        1: ["B", "C", "C", "B", "A"],
        2: ["G", "D", "B", "E", "C"],
        3: ["B", "B", "A", "A", "B", "B", "B", "A", "A", "A"],
        4: ["B", "A", "D", "A", "B"],
        5: ["A", "B", "C", "C", "A", "A", "B", "B", "D", "D"],
      },
      listening: {
        1: ["A", "C", "B", "C", "A", "B", "A"],
        2: ["C", "A", "C", "B", "B", "A"],
        3: ["Town Hall", "jewellers", "Pavilion Gardens", "£6.95 / 6.95£ / 6.95", "Aquarium", "cream tea"],
        4: ["NO", "NO", "YES", "NO", "NO", "YES"],
      },
    },
    {
      id: 3,
      reading: {
        1: ["C", "C", "B", "A", "B"],
        2: ["B", "D", "G", "A", "E"],
        3: ["A", "A", "B", "B", "A", "B", "A", "A", "B", "A"],
        4: ["A", "B", "C", "D", "C"],
        5: ["C", "B", "A", "A", "D", "B", "D", "D", "B", "C"],
      },
      listening: {
        1: ["B", "A", "A", "B", "C", "B", "A"],
        2: ["B", "A", "C", "C", "B", "A"],
        3: ["cash", "street", "Saturday (&) Sunday", "public holidays", "(full) medical", "minicabs"],
        4: ["NO", "YES", "YES", "NO", "YES", "NO"],
      },
    },
    {
      id: 4,
      reading: {
        1: ["B", "A", "C", "B", "C"],
        2: ["C", "E", "B", "A", "G"],
        3: ["A", "B", "B", "A", "B", "A", "B", "A", "A", "B"],
        4: ["B", "D", "C", "A", "D"],
        5: ["B", "C", "A", "D", "B", "A", "C", "D", "B", "A"],
      },
      listening: {
        1: ["B", "A", "C", "A", "A", "A", "B"],
        2: ["B", "A", "B", "C", "B", "A"],
        3: ["(rich) Lords", "(small) (Norman) church", "hiding places", "(traditional) lunch", "witchcraft", "five bridges / 5 bridges"],
        4: ["NO", "YES", "YES", "NO", "NO", "NO"],
      },
    },
    {
      id: 5,
      reading: {
        1: ["A", "B", "B", "C", "A"],
        2: ["D", "B", "H", "E", "G"],
        3: ["A", "B", "B", "A", "B", "A", "A", "B", "B", "A"],
        4: ["B", "C", "A", "D", "C"],
        5: ["C", "B", "C", "A", "D", "B", "C", "A", "C", "B"],
      },
      listening: {
        1: ["B", "A", "C", "A", "A", "C", "B"],
        2: ["B", "B", "A", "C", "B", "C"],
        3: ["exercise", "tracksuit", "(specific) targets", "relaxation", "fitness strategies", "105 pounds / £105"],
        4: ["NO", "NO", "YES", "YES", "NO", "NO"],
      },
    },
    {
      id: 6,
      reading: {
        1: ["B", "B", "A", "B", "C"],
        2: ["C", "B", "G", "A", "D"],
        3: ["B", "B", "B", "A", "A", "B", "B", "B", "A", "A"],
        4: ["C", "B", "A", "D", "B"],
        5: ["B", "A", "C", "C", "D", "A", "A", "B", "C", "D"],
      },
      listening: {
        1: ["C", "B", "A", "A", "B", "B", "C"],
        2: ["B", "C", "A", "C", "A", "B"],
        3: ["6-7 / 6...7 / 6 to 7", "(a packed) lunch", "twelve / 12", "11.30 / 11:30", "5 pounds / £5", "water aerobics"],
        4: ["NO", "NO", "NO", "YES", "YES", "YES"],
      },
    },
    {
      id: 7,
      reading: {
        1: ["C", "B", "C", "A", "B"],
        2: ["C", "E", "F", "A", "D"],
        3: ["A", "B", "A", "B", "A", "A", "B", "B", "B", "A"],
        4: ["C", "D", "A", "B", "A"],
        5: ["D", "A", "B", "B", "A", "D", "D", "C", "C", "B"],
      },
      listening: {
        1: ["C", "B", "A", "A", "B", "B", "C"],
        2: ["C", "B", "A", "B", "C", "B"],
        3: ["self-service", "Demonstration", "charcoal", "Picnic", "reception", "tutorial"],
        4: ["YES", "NO", "NO", "YES", "YES", "YES"],
      },
    },
    {
      id: 8,
      reading: {
        1: ["B", "C", "A", "C", "A"],
        2: ["E", "B", "D", "A", "H"],
        3: ["A", "B", "B", "A", "B", "A", "A", "B", "A", "A"],
        4: ["C", "C", "B", "A", "D"],
        5: ["C", "A", "D", "D", "A", "B", "C", "B", "A", "C"],
      },
      listening: {
        1: ["C", "A", "C", "B", "B", "C", "A"],
        2: ["C", "B", "B", "A", "C", "A"],
        3: ["four / 4", "2.30pm / 2:30pm / 2.30 pm", "£24.50 / 24.50", "half price", "online", "closes / finishes"],
        4: ["YES", "NO", "NO", "YES", "NO", "NO"],
      },
    },
    {
      id: 9,
      reading: {
        1: ["A", "B", "A", "C", "B"],
        2: ["F", "C", "A", "H", "E"],
        3: ["B", "B", "B", "A", "A", "B", "A", "A", "B", "A"],
        4: ["C", "D", "A", "B", "A"],
        5: ["D", "B", "A", "D", "D", "A", "D", "C", "D", "B"],
      },
      listening: {
        1: ["A", "C", "C", "B", "A", "B", "C"],
        2: ["A", "C", "C", "B", "C", "B"],
        3: ["14 to 18 / 14-18", "blog", "girls and boys", "the square", "10 a.m. / 10am / 10 am", "394 944 9025"],
        4: ["NO", "NO", "YES", "YES", "YES", "NO"],
      },
    },
    {
      id: 10,
      reading: {
        1: ["B", "C", "B", "C", "C"],
        2: ["G", "B", "F", "H", "A"],
        3: ["B", "A", "A", "B", "A", "B", "A", "B", "B", "B"],
        4: ["D", "C", "D", "A", "A"],
        5: ["B", "B", "A", "D", "C", "B", "A", "C", "D", "C"],
      },
      listening: {
        1: ["C", "A", "A", "B", "C", "B", "A"],
        2: ["A", "B", "C", "C", "B", "A"],
        3: ["rescue", "your pet", "northcountiesrescue@gmail.com", "12th September (4pm)", "gift certificate", "calendar"],
        4: ["NO", "NO", "NO", "NO", "YES", "NO"],
      },
    },
  ];

  // Official 30 B1 Writing Part 1 Sentences + Accepted Keys + Teacher Grammar Notes
  const WRITING_PART1 = [
    {
      id: 1,
      original: "If you don't practise regularly, you won't improve your English.",
      starter: "You won't",
      answers: [
        "You won't improve your English unless you practise regularly.",
        "You won't improve your English unless you practice regularly.",
      ],
      note: "If ... not = unless (nếu không... thì...).",
    },
    {
      id: 2,
      original: "The man who teaches English at her school is Mr. Tony.",
      starter: "The man",
      answers: [
        "The man teaching English at her school is Mr. Tony.",
        "The man that teaches English at her school is Mr. Tony.",
      ],
      note: "Rút gọn mệnh đề quan hệ chủ động (V-ing) hoặc đổi who → that.",
    },
    {
      id: 3,
      original: "You can read this book both at home and in the library.",
      starter: "This book",
      answers: [
        "This book can be read both at home and in the library.",
        "This book can be read either at home or in the library.",
        "This book can be read in both places: at home and in the library.",
        "This book can be read at home as well as in the library.",
      ],
      note: "Bị động với động từ khiếm khuyết: S + can + be + V3/ed (read – read – read).",
    },
    {
      id: 4,
      original: "A lot of students join the after-school program.",
      starter: "There are",
      answers: [
        "There are a lot of students who join the after-school program.",
        "There are a lot of students joining the after-school program.",
        "There are many students who join the after-school program.",
        "There are many students joining the after-school program.",
      ],
      note: "There are + danh từ số nhiều + who V / V-ing.",
    },
    {
      id: 5,
      original: "\"I haven't got money to buy a new laptop.\", he said.",
      starter: "He said that",
      answers: [
        "He said that he hadn't got money to buy a new laptop.",
        "He said that he didn't get money to buy a new laptop.",
        "He said that he didn't have money to buy a new laptop.",
      ],
      note: "Câu tường thuật: đổi ngôi I → he và lùi thì (haven't got → hadn't got / didn't have).",
    },
    {
      id: 6,
      original: "It is easier to concentrate in a quiet library than in a noisy café.",
      starter: "Concentrating",
      answers: [
        "Concentrating in a quiet library is easier than in a noisy café.",
        "Concentrating in a quiet library is easier than in a noisy cafe.",
      ],
      note: "Đưa V-ing lên làm chủ ngữ: V-ing + ... + is easier than ...",
    },
    {
      id: 7,
      original: "The rules that are given in the book are very important.",
      starter: "The rules",
      answers: [
        "The rules given in the book are very important.",
        "The rules which are given in the book are very important.",
        "The rules in the book are very important.",
      ],
      note: "Rút gọn mệnh đề quan hệ bị động (V3/ed) hoặc đổi that → which.",
    },
    {
      id: 8,
      original: "The last time I visited my grandparents was in July.",
      starter: "I haven't",
      answers: [
        "I haven't visited my grandparents since July.",
      ],
      note: "The last time S + V2/ed ... was + mốc thời gian = S + haven't/hasn't + V3/ed + since + mốc thời gian.",
    },
    {
      id: 9,
      original: "When I first learned to drive, I often stalled the car.",
      starter: "When I first learned to drive",
      answers: [
        "When I first learned to drive, I used to stall the car.",
      ],
      note: "Thói quen trong quá khứ (often + V2/ed) = used to + V-nguyên mẫu.",
    },
    {
      id: 10,
      original: "After reading the safety instructions, they decided to start the experiment.",
      starter: "They",
      answers: [
        "They read the safety instructions and then started the experiment.",
        "They had read the safety instructions and then started the experiment.",
        "They had read the safety instructions before starting the experiment.",
        "They had read the safety instructions before they started the experiment.",
      ],
      note: "Hành động xảy ra trước dùng QKHT: S + had + V3/ed + before + S + V2/ed (hoặc before + V-ing).",
    },
    {
      id: 11,
      original: "It is two months since we last had a team meeting.",
      starter: "We",
      answers: [
        "We haven't had a team meeting for two months.",
        "We have not had a team meeting for two months.",
      ],
      note: "It is + khoảng thời gian + since S last V2/ed = S + haven't/hasn't + V3/ed + for + khoảng thời gian.",
    },
    {
      id: 12,
      original: "The girl who is wearing a blue T-shirt is Susan.",
      starter: "It",
      answers: [
        "It is Susan who is wearing a blue T-shirt.",
        "It's Susan who is wearing a blue T-shirt.",
        "The girl in the blue T-shirt is Susan.",
      ],
      note: "Câu chẻ nhấn mạnh (Cleft sentence): It is + [người] + who + ...",
    },
    {
      id: 13,
      original: "The company hired two new accountants last month.",
      starter: "Two new accountants",
      answers: [
        "Two new accountants were hired by the company last month.",
      ],
      note: "Bị động quá khứ đơn: S + was/were + V3/ed (+ by O).",
    },
    {
      id: 14,
      original: "She didn't save enough money to buy a new laptop.",
      starter: "She",
      answers: [
        "She saved too little money to buy a new laptop.",
      ],
      note: "not enough money = too little money + to V (quá ít đến nỗi không thể...).",
    },
    {
      id: 15,
      original: "The new singer performed well at her debut show.",
      starter: "The new singer",
      answers: [
        "The new singer gave a good performance at her debut show.",
      ],
      note: "perform well → give a good performance (quá khứ: gave).",
    },
    {
      id: 16,
      original: "John will go hiking this weekend if he doesn't catch a cold.",
      starter: "John will go hiking this weekend",
      answers: [
        "John will go hiking this weekend unless he catches a cold.",
      ],
      note: "if ... doesn't + V = unless + S + V(s/es) (nhớ chia catches với he!).",
    },
    {
      id: 17,
      original: "My mother said: \"We will visit your grandparents tomorrow.\"",
      starter: "My mother said that",
      answers: [
        "My mother said that we would visit my grandparents the next day.",
        "My mother said that we would visit my grandparents the following day.",
      ],
      note: "Tường thuật: will → would, your → my, tomorrow → the next day / the following day.",
    },
    {
      id: 18,
      original: "The village has very few buses at night.",
      starter: "There aren't",
      answers: [
        "There aren't many buses at night in this village.",
        "There aren't many buses at night in the village.",
      ],
      note: "has very few + N số nhiều = There aren't many + N số nhiều.",
    },
    {
      id: 19,
      original: "You must not use mobile phones in the exam room.",
      starter: "You are not",
      answers: [
        "You are not allowed to use mobile phones in the exam room.",
      ],
      note: "must not + V = am/is/are not allowed to + V (không được phép).",
    },
    {
      id: 20,
      original: "We began this project last month.",
      starter: "We have",
      answers: [
        "We have worked on this project for a month.",
        "We have been working on this project for a month.",
      ],
      note: "began ... last month → Hiện tại hoàn thành (have worked on / have been working on) + for a month.",
    },
    {
      id: 21,
      original: "I have never seen such a beautiful building as this one.",
      starter: "This is",
      answers: [
        "This is the most beautiful building I've ever seen.",
        "This is the most beautiful building I have ever seen.",
      ],
      note: "never seen such a + adj + N = This is the most + adj + N + I've ever seen.",
    },
    {
      id: 22,
      original: "They couldn't drive quickly because there was so much traffic.",
      starter: "There was",
      answers: [
        "There was too much traffic for them to drive quickly.",
      ],
      note: "so much + N không đếm được = too much + N + for O + to V.",
    },
    {
      id: 23,
      original: "People grow rice in many Asian countries.",
      starter: "Rice",
      answers: [
        "Rice is grown in many Asian countries.",
      ],
      note: "Bị động hiện tại đơn: S + am/is/are + V3/ed (grow – grew – grown).",
    },
    {
      id: 24,
      original: "\"Did you lock the door?\" she asked me.",
      starter: "She asked me",
      answers: [
        "She asked me if I had locked the door.",
        "She asked me whether I had locked the door.",
      ],
      note: "Tường thuật câu hỏi Yes/No: S + asked + O + if/whether + S + V (lùi QKĐ → QKHT had + V3/ed).",
    },
    {
      id: 25,
      original: "Her doctor said she should exercise more.",
      starter: "Her doctor",
      answers: [
        "Her doctor advised her to exercise more.",
        "Her doctor wanted her to exercise more.",
      ],
      note: "said she should V → advised/wanted + O + to V.",
    },
    {
      id: 26,
      original: "Why don't you book a guided trip?",
      starter: "You",
      answers: [
        "You should book a guided trip.",
        "You'd better book a guided trip.",
        "You had better book a guided trip.",
      ],
      note: "Lời khuyên: Why don't you + V? = You should / You had better ('d better) + V.",
    },
    {
      id: 27,
      original: "It's too dark to take good photos.",
      starter: "It isn't",
      answers: [
        "It isn't light enough to take good photos.",
        "It isn't bright enough to take good photos.",
      ],
      note: "too + adj + to V = isn't + adj trái nghĩa (light/bright) + enough + to V.",
    },
    {
      id: 28,
      original: "If you don't buy a ticket, you can't enter the museum.",
      starter: "You can't enter the museum",
      answers: [
        "You can't enter the museum unless you buy a ticket.",
      ],
      note: "If ... don't = unless (trừ phi bạn mua vé).",
    },
    {
      id: 29,
      original: "They arrived late because they took the wrong bus.",
      starter: "If they hadn't",
      answers: [
        "If they hadn't taken the wrong bus, they wouldn't have arrived late.",
        "If they hadn't taken the wrong bus, they would not have arrived late.",
      ],
      note: "Điều kiện loại 3 (trái sự thật quá khứ): If + S + had(n't) + V3/ed, S + would(n't) + have + V3/ed.",
    },
    {
      id: 30,
      original: "There aren't many shops in this village.",
      starter: "There are very",
      answers: [
        "There are very few shops in this village.",
      ],
      note: "aren't many + N số nhiều = are very few + N số nhiều (ngược với câu 18).",
    },
  ];

  const tests = RAW_TESTS.map((t) => ({
    ...t,
    ...makeAssets(t.id),
  }));

  window.B1_DATA = {
    meta: {
      school: "Đề cương B1 · Đại học Văn Hiến (Succeed in Cambridge PET)",
      readingParts: [
        { part: 1, name: "Part 1", desc: "Thông báo ngắn (A/B/C)", startQ: 1, endQ: 5, type: "choice", options: ["A", "B", "C"], pointsPerQ: 0.2 },
        { part: 2, name: "Part 2", desc: "Multiple matching (A–H)", startQ: 6, endQ: 10, type: "choice", options: ["A", "B", "C", "D", "E", "F", "G", "H"], pointsPerQ: 0.3 },
        { part: 3, name: "Part 3", desc: "Đúng / Sai (A = Đúng · B = Sai)", startQ: 11, endQ: 20, type: "choice", options: ["A", "B"], optionLabels: { A: "A (Đúng)", B: "B (Sai)" }, pointsPerQ: 0.3 },
        { part: 4, name: "Part 4", desc: "Đọc hiểu trắc nghiệm (A–D)", startQ: 21, endQ: 25, type: "choice", options: ["A", "B", "C", "D"], pointsPerQ: 0.3 },
        { part: 5, name: "Part 5", desc: "Cloze text điền từ (A–D)", startQ: 26, endQ: 35, type: "choice", options: ["A", "B", "C", "D"], pointsPerQ: 0.3 },
      ],
      listeningParts: [
        { part: 1, name: "Part 1", desc: "Nghe chọn hình ảnh (A/B/C)", startQ: 1, endQ: 7, type: "choice", options: ["A", "B", "C"], pointsPerQ: 0.4 },
        { part: 2, name: "Part 2", desc: "Nghe trắc nghiệm (A/B/C)", startQ: 8, endQ: 13, type: "choice", options: ["A", "B", "C"], pointsPerQ: 0.4 },
        { part: 3, name: "Part 3", desc: "Nghe điền thông tin (Note completion)", startQ: 14, endQ: 19, type: "text", pointsPerQ: 0.4 },
        { part: 4, name: "Part 4", desc: "Nghe Đúng / Sai (YES / NO)", startQ: 20, endQ: 25, type: "choice", options: ["YES", "NO"], optionLabels: { YES: "A · YES", NO: "B · NO" }, pointsPerQ: 0.4 },
      ],
    },
    tests,
    writingPart1: WRITING_PART1,
  };
})();
