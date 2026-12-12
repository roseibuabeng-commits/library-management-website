/**
 * DEMO DATASET — used only by the offline demo backend.
 * Mirrors the real Firestore schema exactly, so the same services and views run
 * unchanged against a live project once Firebase credentials are supplied.
 *
 * Everything is generated relative to "now" so overdue loans stay overdue.
 */
import { createDemoPdf } from './demo-pdf.js';

export const SEED_VERSION = 'tss-demo-2026-01';

const DAY = 86400000;
const day = (n, from) => from - n * DAY;
const due = (n, from) => from + n * DAY;

export const DEMO_CREDENTIALS = [
  { role: 'Super Admin', name: 'Mrs. Akosua Boateng', login: 'akosua.boateng@tss.edu.gh', password: 'admin2026' },
  { role: 'Librarian', name: 'Mr. Kwame Asare', login: 'kwame.asare@tss.edu.gh', password: 'librarian2026' },
  { role: 'Library Staff', name: 'Ms. Efua Danso', login: 'efua.danso@tss.edu.gh', password: 'staff2026' },
  { role: 'Student', name: 'Ama Serwaa', login: 'TSS2024001', password: 'student2026' }
];

export const SHELF_DEFS = [
  { id: 'sh_atlas', name: 'Atlas', code: 'ATL', location: 'Bay A · Wall rack 1', capacity: 120, description: 'World, continental and Ghana atlases plus map sets.' },
  { id: 'sh_fiction', name: 'Fiction', code: 'FIC', location: 'Bay B · Shelves 1–6', capacity: 640, description: 'Novels, short stories and African fiction.' },
  { id: 'sh_dictionaries', name: 'Dictionaries', code: 'DIC', location: 'Bay A · Reference corner', capacity: 90, description: 'English, French and Twi dictionaries and thesauruses.' },
  { id: 'sh_newspapers', name: 'Newspapers', code: 'NEW', location: 'Reading Area · Periodical rack', capacity: 60, description: 'Daily newspapers and current periodicals.' },
  { id: 'sh_science', name: 'Science', code: 'SCI', location: 'Bay C · Shelves 1–4', capacity: 420, description: 'Biology, chemistry, physics and integrated science.' },
  { id: 'sh_mathematics', name: 'Mathematics', code: 'MAT', location: 'Bay C · Shelf 5', capacity: 260, description: 'Core and elective mathematics for SHS.' },
  { id: 'sh_english', name: 'English and Literature', code: 'ENG', location: 'Bay B · Shelf 7', capacity: 380, description: 'English language, comprehension and literature set texts.' },
  { id: 'sh_reference', name: 'Reference Materials', code: 'REF', location: 'Bay A · Shelf 4', capacity: 180, description: 'Encyclopaedias, yearbooks, past questions and gazettes.' },
  { id: 'sh_general', name: 'General Reading', code: 'GEN', location: 'Reading Area · Open shelves', capacity: 300, description: 'Biography, history, career guidance and general interest.' }
];

/** Book title definitions: copies are generated from `copies` count. */
const BOOK_DEFS = [
  {
    id: 'bk_things_fall_apart', title: 'Things Fall Apart', author: 'Chinua Achebe', isbn: '9780385474542',
    code: 'FIC-0001', subject: 'Literature-in-English', category: 'Fiction', publisher: 'Heinemann', year: 1958,
    shelfId: 'sh_fiction', copies: 6, featured: true,
    description: 'The classic story of Okonkwo, an Igbo leader whose world is transformed by the arrival of missionaries and colonial administration in Umuofia.'
  },
  {
    id: 'bk_beautyful_ones', title: 'The Beautyful Ones Are Not Yet Born', author: 'Ayi Kwei Armah', isbn: '9780435900045',
    code: 'FIC-0002', subject: 'Literature-in-English', category: 'Fiction', publisher: 'Heinemann', year: 1968,
    shelfId: 'sh_fiction', copies: 4, featured: true,
    description: 'A searing novel of post-independence Ghana, following an unnamed railway clerk who refuses to be corrupted by the new elite of the Nkrumah era.'
  },
  {
    id: 'bk_homegoing', title: 'Homegoing', author: 'Yaa Gyasi', isbn: '9780241975237',
    code: 'FIC-0003', subject: 'Literature-in-English', category: 'Fiction', publisher: 'Penguin', year: 2016,
    shelfId: 'sh_fiction', copies: 3, featured: true,
    description: 'Two half-sisters born in eighteenth-century Ghana, one sold into slavery, the other married to a British officer. Their descendants trace 300 years of history.'
  },
  {
    id: 'bk_changes', title: 'Changes: A Love Story', author: 'Ama Ata Aidoo', isbn: '9780865433717',
    code: 'FIC-0004', subject: 'Literature-in-English', category: 'Fiction', publisher: 'Feminist Press', year: 1993,
    shelfId: 'sh_fiction', copies: 3,
    description: 'Esi, a statistician in Accra, leaves a marriage that cannot give her freedom, and negotiates love, work and motherhood on her own terms.'
  },
  {
    id: 'bk_purple_hibiscus', title: 'Purple Hibiscus', author: 'Chimamanda Ngozi Adichie', isbn: '9781616202415',
    code: 'FIC-0005', subject: 'Literature-in-English', category: 'Fiction', publisher: 'Algonquin Books', year: 2003,
    shelfId: 'sh_fiction', copies: 4, featured: true,
    description: 'Fifteen-year-old Kambili grows up in a wealthy Nigerian household ruled by a devout, violent father, until a visit to her aunt changes everything.'
  },
  {
    id: 'bk_efuru', title: 'Efuru', author: 'Flora Nwapa', isbn: '9780435901349',
    code: 'FIC-0006', subject: 'Literature-in-English', category: 'Fiction', publisher: 'Heinemann', year: 1966,
    shelfId: 'sh_fiction', copies: 2,
    description: 'The first novel by a Nigerian woman to be published in English, telling the story of a successful but childless trader in a lakeside Igbo community.'
  },
  {
    id: 'bk_animal_farm', title: 'Animal Farm', author: 'George Orwell', isbn: '9780452284241',
    code: 'FIC-0007', subject: 'English Language', category: 'Fiction', publisher: 'Signet Classics', year: 1945,
    shelfId: 'sh_fiction', copies: 5,
    description: 'A group of farm animals rebel against their owner and set up a society based on equality — with unsettling consequences.'
  },
  {
    id: 'bk_old_man_sea', title: 'The Old Man and the Sea', author: 'Ernest Hemingway', isbn: '9780684801223',
    code: 'FIC-0008', subject: 'English Language', category: 'Fiction', publisher: 'Scribner', year: 1952,
    shelfId: 'sh_fiction', copies: 3,
    description: 'Santiago, an ageing fisherman, battles a giant marlin far out in the Gulf Stream. A short study of endurance and dignity.'
  },
  {
    id: 'bk_so_long_letter', title: 'So Long a Letter', author: 'Mariama Bâ', isbn: '9780435905555',
    code: 'FIC-0009', subject: 'Literature-in-English', category: 'Fiction', publisher: 'Heinemann', year: 1979,
    shelfId: 'sh_fiction', copies: 3,
    description: 'Ramatoulaye writes an extended letter to her friend Aissatou, reflecting on marriage, widowhood and independence in Senegal.'
  },
  {
    id: 'bk_african_child', title: 'The African Child', author: 'Camara Laye', isbn: '9780374528019',
    code: 'FIC-0010', subject: 'Literature-in-English', category: 'Fiction', publisher: 'Farrar, Straus and Giroux', year: 1953,
    shelfId: 'sh_fiction', copies: 2,
    description: 'A gentle autobiographical novel of a boyhood in Guinea, of a father who works with gold and a mother whose presence is protective and powerful.'
  },
  {
    id: 'bk_anowa', title: 'Anowa', author: 'Ama Ata Aidoo', isbn: '9781577661443',
    code: 'ENG-0011', subject: 'Literature-in-English', category: 'Drama', publisher: 'Waveland Press', year: 1970,
    shelfId: 'sh_english', copies: 4,
    description: 'A stage play in which Anowa defies her family to marry a man she chooses, and confronts the cost of ambition and childlessness.'
  },
  {
    id: 'bk_core_maths', title: 'Core Mathematics for Senior High Schools', author: 'Ghana Education Service', isbn: '9789988021011',
    code: 'MAT-0012', subject: 'Mathematics', category: 'Textbook', publisher: 'Ghana Education Service', year: 2023,
    shelfId: 'sh_mathematics', copies: 8, featured: true,
    description: 'The approved SHS core mathematics textbook: number and numeration, algebra, geometry, trigonometry, statistics and probability, with WASSCE practice.'
  },
  {
    id: 'bk_elective_maths', title: 'Elective Mathematics for Senior High Schools', author: 'Ghana Education Service', isbn: '9789988021028',
    code: 'MAT-0013', subject: 'Elective Mathematics', category: 'Textbook', publisher: 'Ghana Education Service', year: 2023,
    shelfId: 'sh_mathematics', copies: 6,
    description: 'Sets, functions, vectors, calculus and mechanics for elective mathematics students preparing for WASSCE.'
  },
  {
    id: 'bk_integrated_science', title: 'Integrated Science for Senior High Schools', author: 'Ghana Education Service', isbn: '9789988021035',
    code: 'SCI-0014', subject: 'Integrated Science', category: 'Textbook', publisher: 'Ghana Education Service', year: 2023,
    shelfId: 'sh_science', copies: 7,
    description: 'Core integrated science covering diversity of matter, cycles, systems, energy and interactions of matter, with practical activities.'
  },
  {
    id: 'bk_biology', title: 'Biology for Senior High Schools', author: 'Ghana Education Service', isbn: '9789988021042',
    code: 'SCI-0015', subject: 'Biology', category: 'Textbook', publisher: 'Ghana Education Service', year: 2023,
    shelfId: 'sh_science', copies: 5,
    description: 'Cell biology, genetics, ecology, physiology and evolution for elective biology students.'
  },
  {
    id: 'bk_chemistry', title: 'Chemistry for Senior High Schools', author: 'Ghana Education Service', isbn: '9789988021059',
    code: 'SCI-0016', subject: 'Chemistry', category: 'Textbook', publisher: 'Ghana Education Service', year: 2023,
    shelfId: 'sh_science', copies: 5,
    description: 'Atomic structure, bonding, acids and bases, organic chemistry and quantitative analysis with laboratory guidance.'
  },
  {
    id: 'bk_physics', title: 'Physics for Senior High Schools', author: 'Ghana Education Service', isbn: '9789988021066',
    code: 'SCI-0017', subject: 'Physics', category: 'Textbook', publisher: 'Ghana Education Service', year: 2023,
    shelfId: 'sh_science', copies: 5,
    description: 'Mechanics, waves, electricity, magnetism and modern physics for elective physics students.'
  },
  {
    id: 'bk_ict', title: 'Information and Communication Technology for SHS', author: 'Ghana Education Service', isbn: '9789988021073',
    code: 'SCI-0018', subject: 'ICT', category: 'Textbook', publisher: 'Ghana Education Service', year: 2022,
    shelfId: 'sh_science', copies: 4,
    description: 'Computer systems, word processing, spreadsheets, databases, networks and responsible use of the internet.'
  },
  {
    id: 'bk_english_shs', title: 'English Language for Senior High Schools', author: 'Ghana Education Service', isbn: '9789988021080',
    code: 'ENG-0019', subject: 'English Language', category: 'Textbook', publisher: 'Ghana Education Service', year: 2023,
    shelfId: 'sh_english', copies: 8,
    description: 'Comprehension, summary, vocabulary development, essay writing and literature appreciation for SHS English.'
  },
  {
    id: 'bk_literature_guide', title: 'Literature in English: A Student Companion', author: 'Ghana Association of Writers', isbn: '9789988021097',
    code: 'ENG-0020', subject: 'Literature-in-English', category: 'Study Guide', publisher: 'Ghana Association of Writers', year: 2021,
    shelfId: 'sh_english', copies: 3,
    description: 'How to read poetry, prose and drama closely, with worked examples from West African set texts.'
  },
  {
    id: 'bk_social_studies', title: 'Social Studies for Senior High Schools', author: 'Ghana Education Service', isbn: '9789988021103',
    code: 'REF-0021', subject: 'Social Studies', category: 'Textbook', publisher: 'Ghana Education Service', year: 2023,
    shelfId: 'sh_reference', copies: 5,
    description: 'Ghanaian governance, citizenship, culture, economic life and regional cooperation for SHS social studies.'
  },
  {
    id: 'bk_collins_atlas', title: 'Collins Student Atlas', author: 'Collins Maps', isbn: '9780008317325',
    code: 'ATL-0022', subject: 'Geography', category: 'Atlas', publisher: 'Collins', year: 2019,
    shelfId: 'sh_atlas', copies: 6,
    description: 'Up-to-date reference atlas with world, continental and Ghana maps, thematic pages and data tables.'
  },
  {
    id: 'bk_oxford_school_dict', title: 'Oxford School Dictionary', author: 'Oxford University Press', isbn: '9780192745695',
    code: 'DIC-0023', subject: 'English Language', category: 'Dictionary', publisher: 'Oxford University Press', year: 2016,
    shelfId: 'sh_dictionaries', copies: 8,
    description: 'Clear definitions, example sentences and word origins suited to secondary school learners.'
  },
  {
    id: 'bk_oxford_advanced', title: "Oxford Advanced Learner's Dictionary", author: 'Oxford University Press', isbn: '9780194798482',
    code: 'DIC-0024', subject: 'English Language', category: 'Dictionary', publisher: 'Oxford University Press', year: 2015,
    shelfId: 'sh_dictionaries', copies: 4,
    description: 'The standard advanced learner dictionary with pronunciation, collocations and academic vocabulary.'
  },
  {
    id: 'bk_ghana_yearbook', title: 'Ghana Year Book 2024', author: 'Information Services Department', isbn: '9789988110012',
    code: 'REF-0025', subject: 'General Knowledge', category: 'Reference', publisher: 'Information Services Department', year: 2024,
    shelfId: 'sh_reference', copies: 2,
    description: 'Official reference on Ghana\'s government, regions, economy and public institutions.'
  },
  {
    id: 'bk_daily_graphic', title: 'Daily Graphic', author: 'Graphic Communications Group', isbn: '',
    code: 'NEW-0026', subject: 'Current Affairs', category: 'Newspaper', publisher: 'Graphic Communications Group', year: 2026,
    shelfId: 'sh_newspapers', copies: 8, periodical: true,
    description: 'Ghana\'s leading daily newspaper, received each morning. Available for reading in the library only.'
  },
  {
    id: 'bk_ghanaian_times', title: 'The Ghanaian Times', author: 'New Times Corporation', isbn: '',
    code: 'NEW-0027', subject: 'Current Affairs', category: 'Newspaper', publisher: 'New Times Corporation', year: 2026,
    shelfId: 'sh_newspapers', copies: 6, periodical: true,
    description: 'State-owned daily newspaper covering national news, sports and opinion.'
  },
  {
    id: 'bk_long_walk', title: 'Long Walk to Freedom', author: 'Nelson Mandela', isbn: '9780316548182',
    code: 'GEN-0028', subject: 'History', category: 'Biography', publisher: 'Little, Brown', year: 1994,
    shelfId: 'sh_general', copies: 3,
    description: 'The autobiography of Nelson Mandela, from rural childhood to twenty-seven years in prison and the presidency of South Africa.'
  },
  {
    id: 'bk_ghana_reader', title: 'The Ghana Reader: History, Culture, Politics', author: 'Kwasi Konadu & Clifford C. Campbell (eds.)', isbn: '9780822359920',
    code: 'GEN-0029', subject: 'History', category: 'General', publisher: 'Duke University Press', year: 2016,
    shelfId: 'sh_general', copies: 2,
    description: 'A wide-ranging collection of primary sources and essays on Ghanaian history and culture.'
  },
  {
    id: 'bk_ananse_tales', title: 'Ananse Tales from Ghana', author: 'Ghana Book Development Council', isbn: '9789964700121',
    code: 'GEN-0030', subject: 'English Language', category: 'Folklore', publisher: 'Ghana Book Development Council', year: 2018,
    shelfId: 'sh_general', copies: 5,
    description: 'A collection of Kwaku Ananse folk tales retold for young readers, with notes on oral storytelling traditions.'
  },
  {
    id: 'bk_career_guide', title: 'Choosing Your Career After SHS', author: 'Ghana Education Service', isbn: '9789988021110',
    code: 'GEN-0031', subject: 'Career Guidance', category: 'Study Guide', publisher: 'Ghana Education Service', year: 2022,
    shelfId: 'sh_general', copies: 3,
    description: 'Guidance on programmes, tertiary admissions, apprenticeships and career planning for final-year students.'
  }
];

const STUDENT_DEFS = [
  { id: 'stu_ama', studentId: 'TSS2024001', fullName: 'Ama Serwaa', klass: '1 Science 1', email: 'ama.serwaa@tss.edu.gh', interests: ['Fiction', 'Biography', 'Folklore'] },
  { id: 'stu_kofi', studentId: 'TSS2024002', fullName: 'Kofi Mensah', klass: '2 Science 2', email: 'kofi.mensah@tss.edu.gh', interests: ['Science', 'Textbook'] },
  { id: 'stu_abena', studentId: 'TSS2024003', fullName: 'Abena Owusu', klass: '3 Arts 1', email: 'abena.owusu@tss.edu.gh', interests: ['Literature', 'History'] },
  { id: 'stu_yaw', studentId: 'TSS2024004', fullName: 'Yaw Ofori', klass: '1 Business 2', email: 'yaw.ofori@tss.edu.gh', interests: ['Study Guide', 'General'] },
  { id: 'stu_esi', studentId: 'TSS2024005', fullName: 'Esi Agyeman', klass: '2 Arts 1', email: 'esi.agyeman@tss.edu.gh', interests: ['Fiction', 'Drama'] },
  { id: 'stu_kwabena', studentId: 'TSS2024006', fullName: 'Kwabena Asante', klass: '3 Science 1', email: '', interests: ['Mathematics', 'Textbook'] },
  { id: 'stu_adjoa', studentId: 'TSS2024007', fullName: 'Adjoa Nyarko', klass: '1 Arts 2', email: 'adjoa.nyarko@tss.edu.gh', interests: ['Literature', 'Fiction'] },
  { id: 'stu_nana', studentId: 'TSS2024008', fullName: 'Nana Yaa Owusu-Ansah', klass: '2 Business 1', email: 'nana.owusuansah@tss.edu.gh', interests: ['Career Guidance', 'General'] },
  { id: 'stu_kojo', studentId: 'TSS2024009', fullName: 'Kojo Appiah', klass: '3 Arts 3', email: 'kojo.appiah@tss.edu.gh', interests: ['History', 'Biography'] },
  { id: 'stu_akua', studentId: 'TSS2024010', fullName: 'Akua Darko', klass: '1 Science 3', email: 'akua.darko@tss.edu.gh', interests: ['Science', 'Fiction'] },
  { id: 'stu_selorm', studentId: 'TSS2024011', fullName: 'Selorm Agbeko', klass: '2 Science 3', email: '', interests: ['Mathematics'] },
  { id: 'stu_fati', studentId: 'TSS2024012', fullName: 'Fati Issah', klass: '3 Business 2', email: 'fati.issah@tss.edu.gh', interests: ['General', 'Study Guide'], inactive: true }
];

const STAFF_DEFS = [
  { id: 'stf_akosua', staffId: 'TSS-LIB-001', fullName: 'Mrs. Akosua Boateng', email: 'akosua.boateng@tss.edu.gh', phone: '+233 24 555 0101', role: 'super_admin' },
  { id: 'stf_kwame', staffId: 'TSS-LIB-002', fullName: 'Mr. Kwame Asare', email: 'kwame.asare@tss.edu.gh', phone: '+233 24 555 0102', role: 'librarian' },
  { id: 'stf_efua', staffId: 'TSS-LIB-003', fullName: 'Ms. Efua Danso', email: 'efua.danso@tss.edu.gh', phone: '+233 24 555 0103', role: 'library_staff' }
];

/**
 * @param {number} [nowMs]
 * @returns {{version: string, collections: object, accounts: object[], files: object[]}}
 */
export function buildSeedData(nowMs = Date.now()) {
  const shelves = SHELF_DEFS.map((s) => ({
    ...s,
    archived: false,
    createdAt: day(400, nowMs),
    updatedAt: day(400, nowMs)
  }));

  const books = [];
  const bookCopies = [];

  for (const def of BOOK_DEFS) {
    const bookId = def.id;
    const copyIds = [];
    for (let i = 1; i <= def.copies; i++) {
      const copyId = `${bookId.replace('bk_', 'cp_')}_${String(i).padStart(2, '0')}`;
      const barcode = `TSS-${def.code}-${String(i).padStart(2, '0')}`;
      copyIds.push(copyId);
      bookCopies.push({
        id: copyId,
        bookId,
        bookTitle: def.title,
        barcode,
        shelfId: def.shelfId,
        status: 'available',
        condition: i === 1 ? 'good' : (i % 7 === 0 ? 'fair' : 'good'),
        acquisitionDate: day(365 - i, nowMs),
        currentLoanId: null,
        reservedFor: null,
        notes: '',
        createdAt: day(365 - i, nowMs)
      });
    }
    books.push({
      id: bookId,
      title: def.title,
      author: def.author,
      isbn: def.isbn || '',
      bookCode: def.code,
      subject: def.subject,
      category: def.category,
      description: def.description,
      publisher: def.publisher,
      publicationYear: def.year,
      coverUrl: '',
      coverPath: '',
      shelfId: def.shelfId,
      shelfLocation: (SHELF_DEFS.find((sh) => sh.id === def.shelfId) || {}).location || '',
      academicLevel: def.level || 'All levels',
      readingPurpose: def.purpose || 'Supplementary reading',
      totalCopies: def.copies,
      availableCopies: def.copies,
      borrowedCopies: 0,
      reservedCopies: 0,
      status: 'active',
      featured: Boolean(def.featured),
      periodical: Boolean(def.periodical),
      tags: [def.category, def.subject].filter(Boolean),
      timesBorrowed: 0,
      addedAt: day(360, nowMs),
      addedBy: 'stf_akosua',
      updatedAt: day(360, nowMs)
    });
  }

  const staff = STAFF_DEFS.map((s, i) => ({
    ...s,
    active: true,
    suspended: false,
    suspendedReason: '',
    permissionOverrides: {},
    createdAt: day(380 - i, nowMs),
    updatedAt: day(30, nowMs),
    lastLoginAt: day(i, nowMs)
  }));

  const students = STUDENT_DEFS.map((s, i) => ({
    id: s.id,
    studentId: s.studentId,
    fullName: s.fullName,
    class: s.klass,
    email: s.email || '',
    active: !s.inactive,
    interests: s.interests,
    createdAt: day(300 - i * 4, nowMs),
    updatedAt: day(20, nowMs),
    lastLoginAt: day(i + 1, nowMs),
    createdBy: 'stf_akosua'
  }));

  /* ------------------------------------------------------------- loans */
  const loans = [];
  const byCode = (code) => bookCopies.filter((c) => c.barcode.startsWith(`TSS-${code}-`));
  let loanSeq = 1;

  function makeLoan({ copy, student, borrowDaysAgo, durationDays, status, returnedDaysAgo, issuedBy = 'stf_kwame' }) {
    const borrowDate = day(borrowDaysAgo, nowMs);
    const dueDate = due(durationDays - borrowDaysAgo, nowMs);
    const returned = status === 'returned';
    const id = `loan_${String(loanSeq++).padStart(4, '0')}`;
    const staffMember = staff.find((s) => s.id === issuedBy) || staff[1];
    const loan = {
      id,
      copyId: copy.id,
      barcode: copy.barcode,
      bookId: copy.bookId,
      bookTitle: copy.bookTitle,
      studentUid: student.id,
      studentId: student.studentId,
      studentName: student.fullName,
      class: student.class,
      borrowDate,
      dueDate,
      status: returned ? 'returned' : 'active',
      issuedBy,
      issuedByName: staffMember.fullName,
      returnedAt: returned ? day(returnedDaysAgo ?? 0, nowMs) : null,
      returnedTo: returned ? 'stf_kwame' : null,
      renewals: 0,
      notes: ''
    };
    loans.push(loan);
    if (!returned) {
      copy.status = 'borrowed';
      copy.currentLoanId = id;
    }
    return loan;
  }

  const [ama, kofi, abena, yaw, esi, kwabena, adjoa, nana, kojo, akua, selorm] = students;

  // Overdue loans
  makeLoan({ copy: byCode('FIC-0003')[0], student: kwabena, borrowDaysAgo: 30, durationDays: 14, status: 'active' });
  makeLoan({ copy: byCode('FIC-0005')[0], student: nana, borrowDaysAgo: 24, durationDays: 14, status: 'active' });
  makeLoan({ copy: byCode('SCI-0015')[0], student: esi, borrowDaysAgo: 21, durationDays: 14, status: 'active' });
  makeLoan({ copy: byCode('MAT-0012')[0], student: ama, borrowDaysAgo: 18, durationDays: 14, status: 'active' });

  // Current loans
  makeLoan({ copy: byCode('FIC-0001')[0], student: abena, borrowDaysAgo: 6, durationDays: 14, status: 'active' });
  makeLoan({ copy: byCode('FIC-0001')[1], student: yaw, borrowDaysAgo: 3, durationDays: 14, status: 'active' });
  makeLoan({ copy: byCode('FIC-0005')[1], student: akua, borrowDaysAgo: 9, durationDays: 14, status: 'active' });
  makeLoan({ copy: byCode('FIC-0003')[1], student: ama, borrowDaysAgo: 2, durationDays: 14, status: 'active' });
  makeLoan({ copy: byCode('MAT-0013')[0], student: kofi, borrowDaysAgo: 11, durationDays: 14, status: 'active' });
  makeLoan({ copy: byCode('GEN-0028')[0], student: kojo, borrowDaysAgo: 5, durationDays: 14, status: 'active' });

  // Returned history (spread over recent months for the charts)
  makeLoan({ copy: byCode('FIC-0001')[2], student: ama, borrowDaysAgo: 62, durationDays: 14, status: 'returned', returnedDaysAgo: 51 });
  makeLoan({ copy: byCode('FIC-0007')[0], student: kofi, borrowDaysAgo: 48, durationDays: 14, status: 'returned', returnedDaysAgo: 38 });
  makeLoan({ copy: byCode('SCI-0014')[0], student: esi, borrowDaysAgo: 44, durationDays: 14, status: 'returned', returnedDaysAgo: 31 });
  makeLoan({ copy: byCode('ENG-0019')[0], student: abena, borrowDaysAgo: 40, durationDays: 14, status: 'returned', returnedDaysAgo: 27 });
  makeLoan({ copy: byCode('FIC-0002')[0], student: adjoa, borrowDaysAgo: 35, durationDays: 14, status: 'returned', returnedDaysAgo: 22 });
  makeLoan({ copy: byCode('MAT-0012')[1], student: selorm, borrowDaysAgo: 33, durationDays: 14, status: 'returned', returnedDaysAgo: 20 });
  makeLoan({ copy: byCode('DIC-0023')[0], student: yaw, borrowDaysAgo: 28, durationDays: 14, status: 'returned', returnedDaysAgo: 15 });
  makeLoan({ copy: byCode('GEN-0029')[0], student: kojo, borrowDaysAgo: 26, durationDays: 14, status: 'returned', returnedDaysAgo: 12 });
  makeLoan({ copy: byCode('FIC-0009')[0], student: ama, borrowDaysAgo: 22, durationDays: 14, status: 'returned', returnedDaysAgo: 9 });
  makeLoan({ copy: byCode('SCI-0016')[0], student: akua, borrowDaysAgo: 18, durationDays: 14, status: 'returned', returnedDaysAgo: 6 });
  makeLoan({ copy: byCode('FIC-0010')[0], student: adjoa, borrowDaysAgo: 15, durationDays: 14, status: 'returned', returnedDaysAgo: 3 });
  makeLoan({ copy: byCode('GEN-0031')[0], student: nana, borrowDaysAgo: 9, durationDays: 14, status: 'returned', returnedDaysAgo: 1 });

  // Copy condition exceptions
  const lostCopy = byCode('NEW-0026')[7];
  lostCopy.status = 'lost';
  lostCopy.notes = 'Reported missing after 12 Feb morning reading session.';
  const damagedCopy = byCode('SCI-0017')[4];
  damagedCopy.status = 'damaged';
  damagedCopy.condition = 'poor';
  damagedCopy.notes = 'Water damage to pages 40–72; sent to bindery.';

  // Aggregated book counters must always reconcile with copies.
  for (const book of books) {
    const copies = bookCopies.filter((c) => c.bookId === book.id);
    book.totalCopies = copies.length;
    book.availableCopies = copies.filter((c) => c.status === 'available').length;
    book.borrowedCopies = copies.filter((c) => c.status === 'borrowed').length;
    book.reservedCopies = copies.filter((c) => c.status === 'reserved').length;
    book.lostCopies = copies.filter((c) => c.status === 'lost').length;
    book.damagedCopies = copies.filter((c) => c.status === 'damaged').length;
    book.onShelfCopies = book.availableCopies + book.reservedCopies;
    book.unavailableCopies = book.borrowedCopies + book.lostCopies + book.damagedCopies;
    book.timesBorrowed = loans.filter((l) => l.bookId === book.id).length;
  }

  /* ------------------------------------------------------ reservations */
  const reservations = [
    {
      id: 'res_0001', bookId: 'bk_homegoing', bookTitle: 'Homegoing', studentUid: ama.id, studentId: ama.studentId,
      studentName: ama.fullName, class: ama.class, status: 'pending', copyId: null,
      createdAt: day(2, nowMs), readyAt: null, expiresAt: null, handledBy: null, notes: ''
    },
    {
      id: 'res_0002', bookId: 'bk_homegoing', bookTitle: 'Homegoing', studentUid: adjoa.id, studentId: adjoa.studentId,
      studentName: adjoa.fullName, class: adjoa.class, status: 'pending', copyId: null,
      createdAt: day(1, nowMs), readyAt: null, expiresAt: null, handledBy: null, notes: ''
    },
    {
      id: 'res_0003', bookId: 'bk_purple_hibiscus', bookTitle: 'Purple Hibiscus', studentUid: esi.id, studentId: esi.studentId,
      studentName: esi.fullName, class: esi.class, status: 'ready', copyId: null,
      createdAt: day(4, nowMs), readyAt: day(1, nowMs), expiresAt: due(2, nowMs), handledBy: 'stf_kwame', notes: 'Held at the circulation desk.'
    },
    {
      id: 'res_0005', bookId: 'bk_core_maths', bookTitle: 'Core Mathematics for Senior High Schools', studentUid: kofi.id, studentId: kofi.studentId,
      studentName: kofi.fullName, class: kofi.class, status: 'pending', copyId: null,
      createdAt: day(1, nowMs), readyAt: null, expiresAt: null, handledBy: null, notes: ''
    }
  ];
  // Mark a copy reserved for the ready reservation.
  const readyCopy = byCode('FIC-0005').find((c) => c.status === 'available');
  if (readyCopy) {
    readyCopy.status = 'reserved';
    readyCopy.reservedFor = 'res_0003';
    reservations[2].copyId = readyCopy.id;
  }
  const purple = books.find((b) => b.id === 'bk_purple_hibiscus');
  purple.availableCopies = bookCopies.filter((c) => c.bookId === purple.id && c.status === 'available').length;
  purple.reservedCopies = 1;

  /* ------------------------------------------------------ notifications */
  const notifications = [
    {
      id: 'ntf_0001', userUid: ama.id, type: 'overdue', title: 'Book overdue',
      message: '“Core Mathematics for Senior High Schools” was due on ' + new Date(due(-4, nowMs)).toDateString() + '. Please return it to the library.',
      read: false, createdAt: day(4, nowMs), link: '/student/my-borrowings.html'
    },
    {
      id: 'ntf_0002', userUid: ama.id, type: 'borrow', title: 'Borrowing confirmed',
      message: 'You borrowed “Homegoing”. It is due in 12 days.', read: false, createdAt: day(2, nowMs), link: '/student/my-borrowings.html'
    },
    {
      id: 'ntf_0003', userUid: ama.id, type: 'reservation', title: 'Reservation placed',
      message: 'You joined the queue for “Homegoing”. You are number 1 in line.', read: true, createdAt: day(2, nowMs), link: '/student/reservations.html'
    },
    {
      id: 'ntf_0004', userUid: esi.id, type: 'ready', title: 'Book ready for collection',
      message: '“Purple Hibiscus” is waiting for you at the circulation desk until ' + new Date(due(2, nowMs)).toDateString() + '.',
      read: false, createdAt: day(1, nowMs), link: '/student/reservations.html'
    },
    {
      id: 'ntf_0005', userUid: esi.id, type: 'due', title: 'Return reminder',
      message: '“Biology for Senior High Schools” is overdue. Please return it as soon as possible.', read: false, createdAt: day(2, nowMs), link: '/student/my-borrowings.html'
    },
    {
      id: 'ntf_0006', userUid: adjoa.id, type: 'reservation', title: 'Reservation placed',
      message: 'You joined the queue for “Homegoing”. You are number 2 in line.', read: true, createdAt: day(1, nowMs), link: '/student/reservations.html'
    },
    {
      id: 'ntf_0007', userUid: kofi.id, type: 'reservation', title: 'Reservation placed',
      message: 'You joined the queue for “Core Mathematics for Senior High Schools”.', read: true, createdAt: day(1, nowMs), link: '/student/reservations.html'
    },
    {
      id: 'ntf_0008', userUid: 'all_students', type: 'announcement', title: 'New digital resources available',
      message: 'Three new approved study guides have been added to the digital library. Open the Digital Library tab to read them.',
      read: false, createdAt: day(3, nowMs), link: '/student/digital-library.html'
    },
    {
      id: 'ntf_0009', userUid: 'all_staff', type: 'announcement', title: 'Stock-taking on the last Friday of the month',
      message: 'Please ensure all returned copies are shelved before 2:00 pm for the monthly stock check.', read: false, createdAt: day(2, nowMs), link: '/staff/dashboard.html'
    },
    {
      id: 'ntf_0010', userUid: 'stf_kwame', type: 'overdue', title: '4 overdue loans need follow-up',
      message: 'Four books are past their due date. Review the overdue list and contact the borrowers.',
      read: false, createdAt: day(1, nowMs), link: '/staff/borrowing.html'
    }
  ];

  /* ---------------------------------------------------- digital library */
  const digitalResources = [
    {
      id: 'dig_0001', title: 'WASSCE Core Mathematics Revision Notes', description: 'Topic-by-topic revision notes with worked examples and 40 practice questions for core mathematics candidates.',
      category: 'Study Guide', subject: 'Mathematics', published: true, allowDownload: true,
      storagePath: 'digital/dig_0001.pdf', fileName: 'wassce-core-maths-revision.pdf', fileSize: 0, mime: 'application/pdf',
      uploadedBy: 'stf_kwame', uploadedByName: 'Mr. Kwame Asare', uploadedAt: day(20, nowMs), views: 46, downloads: 18
    },
    {
      id: 'dig_0002', title: 'Guide to Using the School Library', description: 'How to find a book, understand shelf codes, borrow and renew, and take care of library materials.',
      category: 'Orientation', subject: 'General Knowledge', published: true, allowDownload: true,
      storagePath: 'digital/dig_0002.pdf', fileName: 'library-orientation-guide.pdf', fileSize: 0, mime: 'application/pdf',
      uploadedBy: 'stf_akosua', uploadedByName: 'Mrs. Akosua Boateng', uploadedAt: day(40, nowMs), views: 91, downloads: 12
    },
    {
      id: 'dig_0003', title: 'Integrated Science Practical Handbook', description: 'Laboratory safety, apparatus diagrams and the standard practical procedures examined at WASSCE.',
      category: 'Practical', subject: 'Integrated Science', published: true, allowDownload: false,
      storagePath: 'digital/dig_0003.pdf', fileName: 'science-practical-handbook.pdf', fileSize: 0, mime: 'application/pdf',
      uploadedBy: 'stf_kwame', uploadedByName: 'Mr. Kwame Asare', uploadedAt: day(8, nowMs), views: 27, downloads: 0
    },
    {
      id: 'dig_0004', title: 'Ghanaian Literature Reading List (Draft)', description: 'Draft reading list prepared for the literature club. Not yet approved for publication.',
      category: 'Reading List', subject: 'Literature-in-English', published: false, allowDownload: false,
      storagePath: 'digital/dig_0004.pdf', fileName: 'literature-reading-list-draft.pdf', fileSize: 0, mime: 'application/pdf',
      uploadedBy: 'stf_efua', uploadedByName: 'Ms. Efua Danso', uploadedAt: day(5, nowMs), views: 0, downloads: 0
    }
  ];

  /* ------------------------------------------------------- activity log */
  const activityLogs = [
    { id: 'log_0001', actorUid: 'stf_kwame', actorName: 'Mr. Kwame Asare', actorRole: 'librarian', action: 'loan.issue', entityType: 'loan', entityId: 'loan_0008', details: 'Issued “Homegoing” to Ama Serwaa (TSS2024001)', createdAt: day(2, nowMs) },
    { id: 'log_0002', actorUid: 'stf_kwame', actorName: 'Mr. Kwame Asare', actorRole: 'librarian', action: 'loan.return', entityType: 'loan', entityId: 'loan_0022', details: 'Received return of “Choosing Your Career After SHS” from Nana Yaa Owusu-Ansah', createdAt: day(1, nowMs) },
    { id: 'log_0003', actorUid: 'stf_akosua', actorName: 'Mrs. Akosua Boateng', actorRole: 'super_admin', action: 'digital.upload', entityType: 'digitalResource', entityId: 'dig_0003', details: 'Uploaded “Integrated Science Practical Handbook”', createdAt: day(8, nowMs) },
    { id: 'log_0004', actorUid: 'stf_efua', actorName: 'Ms. Efua Danso', actorRole: 'library_staff', action: 'reservation.ready', entityType: 'reservation', entityId: 'res_0003', details: 'Marked “Purple Hibiscus” ready for Esi Agyeman', createdAt: day(1, nowMs) },
    { id: 'log_0005', actorUid: 'stf_akosua', actorName: 'Mrs. Akosua Boateng', actorRole: 'super_admin', action: 'settings.update', entityType: 'settings', entityId: 'library', details: 'Updated loan duration to 14 days', createdAt: day(30, nowMs) },
    { id: 'log_0006', actorUid: 'stf_kwame', actorName: 'Mr. Kwame Asare', actorRole: 'librarian', action: 'student.create', entityType: 'student', entityId: 'stu_selorm', details: 'Registered new student Selorm Agbeko (TSS2024011)', createdAt: day(52, nowMs) },
    { id: 'log_0007', actorUid: 'stf_kwame', actorName: 'Mr. Kwame Asare', actorRole: 'librarian', action: 'copy.damaged', entityType: 'bookCopy', entityId: damagedCopy.id, details: `Marked ${damagedCopy.barcode} as damaged`, createdAt: day(10, nowMs) },
    { id: 'log_0008', actorUid: 'stf_efua', actorName: 'Ms. Efua Danso', actorRole: 'library_staff', action: 'copy.lost', entityType: 'bookCopy', entityId: lostCopy.id, details: `Reported ${lostCopy.barcode} as lost`, createdAt: day(6, nowMs) }
  ];

  // Fan out announcements to individual inboxes so read/unread state is
  // per-person (a shared broadcast document could not track read state).
  const expandedNotifications = [];
  for (const item of notifications) {
    if (item.userUid === 'all_students' || item.userUid === 'all_staff') {
      const recipients = item.userUid === 'all_students' ? students.filter((s) => s.active) : staff.filter((s) => s.active);
      recipients.forEach((person, idx) => {
        expandedNotifications.push({
          ...item,
          id: `${item.id}_${idx + 1}`,
          userUid: person.id,
          audience: item.userUid === 'all_students' ? 'students' : 'staff'
        });
      });
    } else {
      expandedNotifications.push(item);
    }
  }

  /* ----------------------------------------------------------- settings */
  const settings = [{
    id: 'library',
    schoolName: 'Tema Secondary School',
    libraryName: 'TSS Library',
    librarianName: 'Mrs. Akosua Boateng',
    shelfCount: 9,
    libraryNotes: 'Reference works and newspapers are for use in the reading room. Textbooks may be borrowed for the loan period set in the library policy.',
    motto: 'Knowledge, Discipline, Service',
    address: 'Community 11, Tema, Greater Accra Region, Ghana',
    phone: '+233 24 555 0100',
    email: 'tsslibrarymanagement@gmail.com',
    academicYear: '2025/2026',
    maxBooksPerStudent: 3,
    loanDurationDays: 14,
    maxRenewals: 1,
    renewalExtensionDays: 7,
    reservationLimit: 2,
    reservationHoldDays: 3,
    blockOverdueBorrowers: true,
    allowStudentSelfRegistration: true,
    requireStaffApprovalForStudents: false,
    notifyOnReservationReady: true,
    notifyOverdueDaysBefore: 2,
    digitalAllowDownloadDefault: true,
    digitalMaxFileSizeMb: 25,
    weeklyOpeningHours: 'Mon–Fri 8:00 am – 5:00 pm · Sat 9:00 am – 1:00 pm',
    returnPolicy: 'Return books to the circulation desk by the due date. Books may be returned during library hours; the desk scans the copy label and stamps the return.',
    overduePolicy: 'Overdue borrowers are notified and cannot borrow again until the book is returned. Repeated lateness is reported to the form tutor.',
    lostDamagedPolicy: 'A lost or damaged copy must be reported immediately. The borrower replaces the copy or pays its current value; the record is marked lost or damaged.',
    approvalRequiredFor: {
      bookAdd: true, bookEdit: true, copyCount: true, shelfMove: true,
      bookArchive: true, classification: true, digital: true, settings: true
    },
    approvalNotifyReviewers: true,
    publicStatistics: true,
    publicAnnouncement: 'Library open Monday to Friday 8:00 am – 5:00 pm and Saturday 9:00 am – 1:00 pm. Borrowing is free for every registered student.',
    updatedAt: day(30, nowMs),
    updatedBy: 'stf_akosua'
  }];

  /* ------------------------------------------------ demo PDF documents */
  const files = [];
  const pdfBodies = {
    dig_0001: {
      title: 'WASSCE Core Mathematics Revision Notes',
      subtitle: 'TSS Library · Tema Secondary School · Digital Library',
      paragraphs: [
        'This revision guide summarises the core mathematics syllabus: number and numeration, algebraic processes, geometry and trigonometry, and statistics and probability.',
        'Work through one topic each day. Attempt every worked example before reading the solution, and keep a separate exercise book for corrections.',
        'Sample question 1. Solve the simultaneous equations 3x + 2y = 16 and x - y = 1. From the second equation x = y + 1. Substituting gives 3(y + 1) + 2y = 16, so 5y = 13 and y = 2.6, x = 3.6. Always check your answer in both original equations.',
        'Sample question 2. A trader buys 40 bags of maize at GH 250 each and sells them at GH 290 each. Calculate the percentage profit. Profit per bag is GH 40, so the percentage profit is 40/250 x 100 = 16%.',
        'Library note: this document is for the personal study of registered TSS students. Do not redistribute it outside the school.'
      ],
      footer: 'TSS Library · Digital Library · Mathematics · Revision'
    },
    dig_0002: {
      title: 'Guide to Using the School Library',
      subtitle: 'TSS Library · Tema Secondary School',
      paragraphs: [
        'Welcome to the TSS Library. The library exists to support every subject taught in the school and to help you build a habit of reading that will last beyond your school years.',
        'Finding a book. Use the online catalogue to search by title, author, subject or ISBN. Each catalogue entry shows the shelf name, the shelf code and the exact shelf location, for example Fiction, FIC-0001, Bay B Shelves 1-6. The barcode label on the back cover identifies each physical copy.',
        'Borrowing. Present your student ID at the circulation desk. The maximum number of books on loan at one time is three, for fourteen days. Borrowers with overdue items cannot borrow again until the items are returned.',
        'Reservations. If every copy of a title is on loan you may join the reservation queue. You will be notified when a copy is ready and it will be held for three days.',
        'Care of materials. Keep books away from water and food, do not fold the corners, and report any damage to library staff. Lost books must be replaced.'
      ],
      footer: 'TSS Library · Orientation · General Knowledge'
    },
    dig_0003: {
      title: 'Integrated Science Practical Handbook',
      subtitle: 'TSS Library · Tema Secondary School',
      paragraphs: [
        'Laboratory safety. Always wear a laboratory coat and safety goggles. Report broken glass immediately. Never taste a chemical and never heat a test tube with its mouth pointing towards a person.',
        'Titration procedure. Rinse the burette with the solution it will contain. Record the initial and final readings to two decimal places on the bottom of the meniscus. Repeat until three concordant titres are obtained.',
        'Observation tables. Draw a ruled table with column headings including the quantities measured and their units. Record all raw data directly, never on scraps of paper.',
        'This handbook is available for reading inside the library. It is not downloadable because the diagrams are copyright of the Ghana Education Service.'
      ],
      footer: 'TSS Library · Practical · Integrated Science'
    }
  };

  for (const [id, body] of Object.entries(pdfBodies)) {
    const bytes = createDemoPdf(body);
    files.push({ key: `digital/${id}.pdf`, blob: new Blob([bytes], { type: 'application/pdf' }), updatedAt: day(10, nowMs) });
    const resource = digitalResources.find((r) => r.id === id);
    if (resource) resource.fileSize = bytes.length;
  }

  // The draft resource has no file on purpose (staff can test publishing rules).
  const draft = digitalResources.find((r) => r.id === 'dig_0004');
  if (draft) draft.fileSize = 0;

  // Sign-in registry: maps a student ID to its authentication email so a
  // student can sign in with either their ID or their email address.
  const studentIds = students.map((s) => ({
    id: s.studentId,
    studentId: s.studentId,
    uid: s.id,
    loginEmail: s.email ? s.email.toLowerCase() : `${s.studentId.toLowerCase()}@${'students.tsslibrary.app'}`,
    createdAt: s.createdAt
  }));

  const accounts = [
    ...staff.map((s) => ({ uid: s.id, email: s.email.toLowerCase(), role: s.role, entity: 'staff', password: s.role === 'super_admin' ? 'admin2026' : s.role === 'librarian' ? 'librarian2026' : 'staff2026' })),
    ...students.map((s) => ({ uid: s.id, email: s.email ? s.email.toLowerCase() : `${s.studentId.toLowerCase()}@students.tsslibrary.app`, role: 'student', entity: 'student', password: 'student2026' }))
  ];

  /* ----------------------------------------------- governance & support */
  const changeRequests = [
    {
      id: 'req_0001', type: 'book.update', entityType: 'book',
      targetId: 'bk_core_maths', targetLabel: 'Core Mathematics for Senior High Schools',
      before: { publisher: 'Sedco', publicationYear: 2019 },
      proposed: { patch: { publisher: 'Sedco Publishing', publicationYear: 2020 } },
      reason: 'The replacement stock is the 2020 imprint; the catalogue still shows 2019.',
      summary: 'Book edit: Core Mathematics for Senior High Schools — publisher, publicationYear',
      status: 'pending', requestedByUid: 'stf_kwame', requestedByName: 'Mr. Kwame Asare',
      requestedByRole: 'librarian', createdAt: day(3, nowMs),
      reviewedByUid: null, reviewedByName: null, reviewedAt: null, reviewComments: '', infoMessage: '', appliedAt: null
    },
    {
      id: 'req_0002', type: 'book.copies', entityType: 'book',
      targetId: 'bk_things_fall_apart', targetLabel: 'Things Fall Apart',
      before: null, proposed: { count: 4, condition: 'good' },
      reason: 'Four replacement copies were donated by the PTA and are on the trolley.',
      summary: 'Add copies: Things Fall Apart — +4 copies',
      status: 'pending', requestedByUid: 'stf_efua', requestedByName: 'Ms. Efua Danso',
      requestedByRole: 'library_staff', createdAt: day(1, nowMs),
      reviewedByUid: null, reviewedByName: null, reviewedAt: null, reviewComments: '', infoMessage: '', appliedAt: null
    },
    {
      id: 'req_0003', type: 'book.classify', entityType: 'book',
      targetId: 'bk_homegoing', targetLabel: 'Homegoing',
      before: { category: 'Fiction', academicLevel: 'All levels' },
      proposed: { patch: { category: 'Literature in English', academicLevel: 'SHS 2', readingPurpose: 'Supplementary reading' } },
      reason: 'The Literature department has added it to the SHS 2 reading list.',
      summary: 'Change classification: Homegoing',
      status: 'approved', requestedByUid: 'stf_kwame', requestedByName: 'Mr. Kwame Asare',
      requestedByRole: 'librarian', createdAt: day(9, nowMs),
      reviewedByUid: 'stf_akosua', reviewedByName: 'Mrs. Akosua Boateng', reviewedAt: day(8, nowMs),
      reviewComments: 'Approved — matches the department reading list.', infoMessage: '', appliedAt: day(8, nowMs)
    },
    {
      id: 'req_0004', type: 'book.archive', entityType: 'book',
      targetId: 'bk_ghana_reader', targetLabel: 'Ghana Reader (out-of-date edition)',
      before: { status: 'active' }, proposed: { status: 'archived' },
      reason: 'Only two tattered copies remain and the syllabus changed.',
      summary: 'Archive book: Biology for SHS (2008 edition)',
      status: 'rejected', requestedByUid: 'stf_efua', requestedByName: 'Ms. Efua Danso',
      requestedByRole: 'library_staff', createdAt: day(14, nowMs),
      reviewedByUid: 'stf_akosua', reviewedByName: 'Mrs. Akosua Boateng', reviewedAt: day(12, nowMs),
      reviewComments: 'Keep it for now — the evening remedial class still uses it.', infoMessage: '', appliedAt: null
    }
  ];

  const adminAppointments = [
    {
      id: 'apt_0001', staffUid: 'stf_kwame', staffName: 'Mr. Kwame Asare',
      staffEmail: 'kwame.asare@tss.edu.gh', staffRole: 'librarian',
      requestedByUid: 'stf_akosua', requestedByName: 'Mrs. Akosua Boateng',
      reason: 'Kwame runs the library day to day and should be able to approve stock changes when I am on leave.',
      status: 'pending', reviewedByUid: null, reviewedByName: null, reviewedAt: null,
      reviewComments: '', createdAt: day(2, nowMs)
    }
  ];

  const supportTickets = [
    {
      id: 'sup_0001', ticketNumber: 'TSS-SUP-' + new Date(nowMs).getFullYear() + '-0001',
      reporterUid: 'stf_efua', reporterName: 'Ms. Efua Danso', reporterRole: 'library_staff',
      reporterIdentifier: 'TSS-LIB-003', email: 'efua.danso@tss.edu.gh', phone: '+233 24 555 0103',
      category: 'QR / barcode scanning problems', title: 'Scanner will not read shelf labels',
      description: 'The camera scanner works on books but will not focus on the printed shelf labels in Bay C. Manual entry works, so the desk is not blocked.',
      status: 'progress', assignedToUid: 'stf_akosua', assignedToName: 'Mrs. Akosua Boateng',
      responses: [
        { id: 'rep_0001', authorUid: 'stf_akosua', authorName: 'Mrs. Akosua Boateng', authorRole: 'super_admin', message: 'Thanks — I have asked for the Bay C labels to be reprinted at a larger size.', internal: false, createdAt: day(1, nowMs) }
      ],
      attachmentPath: '', attachmentName: '', attachmentUrl: '',
      createdAt: day(5, nowMs), updatedAt: day(1, nowMs), resolvedAt: null
    },
    {
      id: 'sup_0002', ticketNumber: 'TSS-SUP-' + new Date(nowMs).getFullYear() + '-0002',
      reporterUid: 'stu_ama', reporterName: 'Ama Serwaa', reporterRole: 'Student',
      reporterIdentifier: 'TSS2024001', email: 'ama.serwaa@tss.edu.gh', phone: '',
      category: 'Digital library problems', title: 'PDF will not open on the library tablet',
      description: 'The digital library page loads but the reader stays blank on the shared tablet in the reading room. It works on my phone.',
      status: 'pending', assignedToUid: null, assignedToName: '', responses: [],
      attachmentPath: '', attachmentName: '', attachmentUrl: '',
      createdAt: day(2, nowMs), updatedAt: day(2, nowMs), resolvedAt: null
    },
    {
      id: 'sup_0003', ticketNumber: 'TSS-SUP-' + new Date(nowMs).getFullYear() + '-0003',
      reporterUid: 'stf_kwame', reporterName: 'Mr. Kwame Asare', reporterRole: 'librarian',
      reporterIdentifier: 'TSS-LIB-002', email: 'kwame.asare@tss.edu.gh', phone: '+233 24 555 0102',
      category: 'Borrowing and return problems', title: 'Return shows an overdue warning after renewal',
      description: 'After renewing a loan the due date changed correctly, but the dashboard still counted the loan as overdue until the next sign-in.',
      status: 'resolved', assignedToUid: 'stf_akosua', assignedToName: 'Mrs. Akosua Boateng',
      responses: [
        { id: 'rep_0002', authorUid: 'stf_akosua', authorName: 'Mrs. Akosua Boateng', authorRole: 'super_admin', message: 'The dashboard now recalculates loan status from the due date on every load. Please confirm it looks right at the desk.', internal: false, createdAt: day(3, nowMs) }
      ],
      attachmentPath: '', attachmentName: '', attachmentUrl: '',
      createdAt: day(11, nowMs), updatedAt: day(3, nowMs), resolvedAt: day(3, nowMs)
    }
  ];

  return {
    version: SEED_VERSION,
    collections: {
      shelves, books, bookCopies, staff, students, studentIds, loans, reservations,
      notifications: expandedNotifications, digitalResources, activityLogs, settings,
      changeRequests, adminAppointments, supportTickets
    },
    accounts,
    files
  };
}
