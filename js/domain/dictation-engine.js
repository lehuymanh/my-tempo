/**
 * Lõi chép chính tả: hàm thuần, không đụng DOM, kho dữ liệu hay mạng.
 * Dùng chung cho trang chép (js/features/dictation.js), tab buổi học và CLI (tools/lib/dictation.mjs).
 * Bản ghi bài chép và tiến độ: js/domain/dictations.js (TA.dictations).
 *
 *   normalize(text, { detail })          → ['i', 'am', …]; detail: [{ t, w, n?, alt?, cliticS? }]
 *   words(text)                          → từ hiển thị (giữ dấu câu), cùng chỉ số w với normalize
 *   alignWords(ref, typed)               → [{ op: 'ok' | 'sub' | 'del' | 'ins' | 'typo', ref, typed, i, w, n, tw }]
 *   alignFirstMode(refWords, typed)      → so khớp chế độ chữ cái đầu (hỗ trợ co rút 2 chiều)
 *   score(ops)                           → { total, correct, typo, missing, extra, wrong, wer, ratio }
 *   compare(text, typed, { mode, ratio, seed }) → { ops, score, marks, extras, blanks }  (mode 'full' | 'first' | 'cloze')
 *   splitSentences(text)                 → [{ text, speaker?, flags?, unit }]
 *   segmentsFromTranscript(t, { duration, start, end, pad }) → [{ i, start, end, text, speaker?, confidence }]
 *   softWordLimit(maxWords)              → giới hạn từ mềm khi câu sắp kết thúc
 *   silenceBoundaries(samples, sampleRate, { win, minSilence, threshold }) → [{ start, end, dur, mid }] (+ .threshold dBFS)
 *   fitBoundaries(silences, sentences, duration) → [{ start, end, confidence, flag }]
 *   refineSegments(segments, silences, { duration }) → câu mới (mốc theo khoảng lặng)
 *   hintsFor(segment, level)             → { level, words, mask, slow?, reveal? }
 *   maskForMode(segment, mode, ratio, seed) → { mode, blanks, display, answers }
 *   schedule(queue, idx, ratio, rand)    → { queue, requeued, at }
 *   sourcesFromExercise(ex)              → nguồn tạo bài chép từ bài nghe có âm thanh và lời thoại
 *   progressOf(rec), effective(rec, seg), errorClass(mark, first), signature(audio, texts)
 *
 * Chuẩn hoá theo kiểu Whisper/jiwer: chữ thường, bỏ dấu câu, co rút 2 chiều, số chữ = chữ số, Anh = Mỹ, bỏ từ đệm.
 */
(function (TA) {
  'use strict';

  // ---------- Tham số ----------
  const PARAMS = Object.freeze({
    GAP_BREAK: 1.0,        // giây: hai cue cách nhau hơn mức này thì ngắt câu
    MAX_DUR: 12,           // giây: câu dài hơn thì tách ở dấu phẩy, liên từ
    MAX_WORDS: 25,         // từ: câu nhiều hơn thì tách ở dấu phẩy, liên từ
    MIN_WORDS: 3,          // từ: câu ít hơn thì gộp với câu kề cùng lượt nói
    MIN_CLAUSE_CHARS: 50,  // ký tự: mỗi phần khi tách câu dài
    PAD: 0.2,              // giây: phát một câu từ start − PAD
    STOP_EARLY: 0.05,      // giây: dừng trước end
    TYPO: 0.75,            // độ giống ký tự tối thiểu để coi là lỗi chính tả (tính nửa điểm)
    PASS: 0.95,            // tỉ lệ từ đúng coi là chép đúng câu
    LOW: 0.8,              // dưới mức này: câu quay lại hôm sau; 0,8–0,95: sau 3 ngày
  });
  const softWordLimit = (maxWords) => Math.min(40, maxWords + Math.max(3, Math.round(maxWords * 0.2)));

  // ---------- Bảng chuẩn hoá ----------
  const IS_HAS = Object.freeze({ t: 'is', alt: ['has'] });
  const WOULD_HAD = Object.freeze({ t: 'would', alt: ['had'] });
  const WOULD_HAD_DID = Object.freeze({ t: 'would', alt: ['had', 'did'] });

  /** Co rút (chữ thường, dấu nháy thẳng) → các từ đầy đủ; 's, 'd nhiều nghĩa mang alt. */
  const CONTRACTIONS = {
    "won't": ['will', 'not'], "can't": ['can', 'not'], cannot: ['can', 'not'], "shan't": ['shall', 'not'],
    "ain't": [{ t: 'is', alt: ['am', 'are', 'has', 'have'] }, 'not'],
    "let's": ['let', 'us'], "y'all": ['you', 'all'], "i'm": ['i', 'am'], "ma'am": ['madam'],
    "ne'er": ['never'], "e'er": ['ever'], "o'er": ['over'],
    gonna: ['going', 'to'], wanna: ['want', 'to'], gotta: ['got', 'to'], kinda: ['kind', 'of'], sorta: ['sort', 'of'],
    lemme: ['let', 'me'], gimme: ['give', 'me'], dunno: ['do', 'not', 'know'], alright: ['all', 'right'],
    "c'mon": ['come', 'on'], cmon: ['come', 'on'], cuz: ['because'],
    outta: ['out', 'of'], lotsa: ['lots', 'of'], lotta: ['lot', 'of'], cuppa: ['cup', 'of'],
    coulda: ['could', 'have'], woulda: ['would', 'have'], shoulda: ['should', 'have'], musta: ['must', 'have'], mighta: ['might', 'have'],
    hafta: ['have', 'to'], hasta: ['has', 'to'], oughta: ['ought', 'to'], tryna: ['trying', 'to'],
    gotcha: ['got', 'you'], betcha: ['bet', 'you'], whatcha: ['what', 'are', 'you'], dontcha: ['do', 'not', 'you'],
    "i'ma": ['i', 'am', 'going', 'to'], imma: ['i', 'am', 'going', 'to'],
    "y'know": ['you', 'know'], "d'you": ['do', 'you'], "let'em": ['let', 'them'],
  };
  for (const p of ['it', 'he', 'she', 'that', 'what', 'there', 'here', 'who', 'where', 'how', 'when', 'why']) CONTRACTIONS[`${p}'s`] = [p, IS_HAS];
  for (const p of ['i', 'you', 'he', 'she', 'it', 'we', 'they', 'that', 'there', 'who', 'what', 'this', 'here', 'where', 'when', 'how']) CONTRACTIONS[`${p}'ll`] = [p, 'will'];
  for (const p of ['i', 'you', 'we', 'they', 'who', 'could', 'would', 'should', 'might', 'must', 'there', 'what', 'where', 'when', 'how', 'why']) CONTRACTIONS[`${p}'ve`] = [p, 'have'];
  for (const p of ['i', 'you', 'he', 'she', 'it', 'we', 'they', 'that', 'there', 'who']) CONTRACTIONS[`${p}'d`] = [p, WOULD_HAD];
  for (const p of ['how', 'what', 'where', 'who', 'why', 'when']) CONTRACTIONS[`${p}'d`] = [p, WOULD_HAD_DID];
  for (const p of ['you', 'we', 'they', 'who', 'what', 'there', 'where', 'when', 'how', 'why', 'that']) CONTRACTIONS[`${p}'re`] = [p, 'are'];
  for (const v of ['is', 'are', 'was', 'were', 'do', 'does', 'did', 'have', 'has', 'had', 'would', 'could', 'should', 'must', 'need', 'might', 'ought', 'dare', 'may', 'used']) {
    CONTRACTIONS[`${v}n't`] = [v, 'not'];
  }
  /** Co rút bắt đầu bằng dấu nháy đơn: kiểm trước khi cắt dấu nháy đầu từ. */
  const LEADING_APOS = {
    "'cause": ['because'], "'til": ['until'], "'em": ['them'], "'bout": ['about'], "'round": ['around'],
    "'tis": ['it', 'is'], "'twas": ['it', 'was'],
  };
  /** Tha bỏ dấu nháy đơn cho dạng rút gọn KHÔNG mơ hồ (tránh từ thật: its, well, ill, were, hell, shed, shell, wed, id). */
  for (const [plain, ap] of [
    ['dont', "don't"], ['cant', "can't"], ['wont', "won't"], ['im', "i'm"],
    ['didnt', "didn't"], ['doesnt', "doesn't"], ['isnt', "isn't"], ['arent', "aren't"],
    ['wasnt', "wasn't"], ['werent', "weren't"], ['hasnt', "hasn't"], ['havent', "haven't"],
    ['hadnt', "hadn't"], ['wouldnt', "wouldn't"], ['couldnt', "couldn't"], ['shouldnt', "shouldn't"],
    ['mustnt', "mustn't"], ['neednt', "needn't"], ['mightnt', "mightn't"], ['oughtnt', "oughtn't"], ['darent', "daren't"],
    ['aint', "ain't"], ['shant', "shan't"],
    ['thats', "that's"], ['theres', "there's"], ['whats', "what's"], ['heres', "here's"],
    ['wheres', "where's"], ['whens', "when's"], ['whys', "why's"], ['hows', "how's"],
    ['youre', "you're"], ['youve', "you've"], ['youll', "you'll"], ['youd', "you'd"],
    ['theyre', "they're"], ['theyve', "they've"], ['theyll', "they'll"], ['theyd', "they'd"],
    ['weve', "we've"], ['ive', "i've"], ['hed', "he'd"], ['whod', "who'd"], ['thatd', "that'd"], ['thered', "there'd"],
    ['whatd', "what'd"], ['whered', "where'd"], ['whend', "when'd"], ['howd', "how'd"], ['whyd', "why'd"],
    ['itll', "it'll"], ['thatll', "that'll"], ['therell', "there'll"], ['wholl', "who'll"], ['whatll', "what'll"],
    ['couldve', "could've"], ['wouldve', "would've"], ['shouldve', "should've"], ['mightve', "might've"], ['mustve', "must've"], ['whove', "who've"],
    ['therere', "there're"], ['whatre', "what're"], ['wherere', "where're"],
    ['hes', "he's"], ['shes', "she's"], ['whos', "who's"], ['lets', "let's"], ['yall', "y'all"], ['maam', "ma'am"],
  ]) {
    CONTRACTIONS[plain] = CONTRACTIONS[ap];
  }
  /** Từ đứng trước 's mà 's là is/has (không phải sở hữu cách). Từ khác giữ nguyên, chỉ bỏ dấu nháy. */
  const S_STEMS = new Set(['it', 'he', 'she', 'that', 'what', 'there', 'here', 'who', 'where', 'how', 'when', 'why',
    'everyone', 'everybody', 'someone', 'somebody', 'nobody', 'nothing', 'something', 'everything', 'anyone', 'anything']);

  /** Chính tả Anh → Mỹ (bảng tay hay gặp trong TOEIC và dạng biến đổi của động từ -ise, -yse). */
  const BRIT_AM = {};
  const pair = (b, a) => { if (b && a && b !== a) BRIT_AM[b] = a; };
  // -our → -or
  ('colour colours coloured colouring colourful colourless colourfully favour favours favoured favouring favourite '
    + 'favourites favourable favourably unfavourable flavour flavours flavoured flavouring flavourful harbour harbours '
    + 'harboured harbouring honour honours honoured honouring honourable honourably humour humours humoured humourless '
    + 'labour labours laboured labouring labourer labourers neighbour neighbours neighbourhood neighbourhoods '
    + 'neighbouring neighbourly rumour rumours rumoured behaviour behaviours behavioural vapour vapours savour savoury '
    + 'savoured endeavour endeavours endeavoured armour armoured odour odours vigour splendour clamour tumour tumours '
    + 'valour ardour rigour parlour parlours saviour candour demeanour fervour')
    .split(' ').forEach((b) => { const k = b.lastIndexOf('our'); pair(b, `${b.slice(0, k)}or${b.slice(k + 3)}`); });
  [
    // -re → -er
    ['centre', 'center'], ['centres', 'centers'], ['centred', 'centered'], ['centring', 'centering'], ['theatre', 'theater'],
    ['theatres', 'theaters'], ['metre', 'meter'], ['metres', 'meters'], ['litre', 'liter'], ['litres', 'liters'], ['fibre', 'fiber'],
    ['fibres', 'fibers'], ['calibre', 'caliber'], ['sombre', 'somber'], ['spectre', 'specter'], ['lustre', 'luster'],
    ['meagre', 'meager'], ['kilometre', 'kilometer'], ['kilometres', 'kilometers'], ['centimetre', 'centimeter'],
    ['centimetres', 'centimeters'], ['millimetre', 'millimeter'], ['millimetres', 'millimeters'], ['manoeuvre', 'maneuver'],
    ['manoeuvres', 'maneuvers'], ['manoeuvred', 'maneuvered'], ['sabre', 'saber'], ['mitre', 'miter'],
    // -ll- (tiếng Anh gấp đôi l)
    ['travelled', 'traveled'], ['travelling', 'traveling'], ['traveller', 'traveler'], ['travellers', 'travelers'],
    ['cancelled', 'canceled'], ['cancelling', 'canceling'], ['labelled', 'labeled'], ['labelling', 'labeling'],
    ['modelled', 'modeled'], ['modelling', 'modeling'], ['fuelled', 'fueled'], ['fuelling', 'fueling'], ['signalled', 'signaled'],
    ['signalling', 'signaling'], ['channelled', 'channeled'], ['channelling', 'channeling'], ['counselled', 'counseled'],
    ['counselling', 'counseling'], ['counsellor', 'counselor'], ['counsellors', 'counselors'], ['dialled', 'dialed'],
    ['dialling', 'dialing'], ['equalled', 'equaled'], ['equalling', 'equaling'], ['levelled', 'leveled'], ['levelling', 'leveling'],
    ['marvelled', 'marveled'], ['marvelling', 'marveling'], ['marvellous', 'marvelous'], ['quarrelled', 'quarreled'],
    ['quarrelling', 'quarreling'], ['totalled', 'totaled'], ['totalling', 'totaling'], ['tunnelled', 'tunneled'],
    ['tunnelling', 'tunneling'], ['jeweller', 'jeweler'], ['jewellers', 'jewelers'], ['jewellery', 'jewelry'],
    ['instalment', 'installment'], ['instalments', 'installments'], ['enrol', 'enroll'], ['enrols', 'enrolls'],
    ['enrolment', 'enrollment'], ['enrolments', 'enrollments'], ['fulfil', 'fulfill'], ['fulfils', 'fulfills'],
    ['fulfilment', 'fulfillment'], ['skilful', 'skillful'], ['skilfully', 'skillfully'], ['wilful', 'willful'], ['distil', 'distill'],
    ['instil', 'instill'], ['woollen', 'woolen'], ['rivalled', 'rivaled'], ['panelled', 'paneled'], ['panelling', 'paneling'],
    ['pedalled', 'pedaled'], ['shovelled', 'shoveled'],
    // -ence → -ense, -ogue → -og
    ['licence', 'license'], ['licences', 'licenses'], ['defence', 'defense'], ['defences', 'defenses'], ['offence', 'offense'],
    ['offences', 'offenses'], ['pretence', 'pretense'], ['catalogue', 'catalog'], ['catalogues', 'catalogs'],
    ['catalogued', 'cataloged'], ['cataloguing', 'cataloging'], ['dialogue', 'dialog'], ['dialogues', 'dialogs'],
    ['analogue', 'analog'], ['analogues', 'analogs'],
    // Từ khác hay gặp trong TOEIC
    ['cheque', 'check'], ['cheques', 'checks'], ['chequebook', 'checkbook'], ['programme', 'program'], ['programmes', 'programs'],
    ['tyre', 'tire'], ['tyres', 'tires'], ['grey', 'gray'], ['greyish', 'grayish'], ['aluminium', 'aluminum'],
    ['aeroplane', 'airplane'], ['aeroplanes', 'airplanes'], ['storey', 'story'], ['storeys', 'stories'], ['pyjamas', 'pajamas'],
    ['pyjama', 'pajama'], ['cosy', 'cozy'], ['cosier', 'cozier'], ['doughnut', 'donut'], ['doughnuts', 'donuts'], ['draught', 'draft'],
    ['draughts', 'drafts'], ['draughtsman', 'draftsman'], ['enquiry', 'inquiry'], ['enquiries', 'inquiries'], ['enquire', 'inquire'],
    ['enquired', 'inquired'], ['enquiring', 'inquiring'], ['enquires', 'inquires'], ['judgement', 'judgment'],
    ['judgements', 'judgments'], ['acknowledgement', 'acknowledgment'], ['acknowledgements', 'acknowledgments'],
    ['ageing', 'aging'], ['practise', 'practice'], ['practised', 'practiced'], ['practising', 'practicing'], ['practises', 'practices'],
    ['sceptical', 'skeptical'], ['sceptic', 'skeptic'], ['scepticism', 'skepticism'], ['moustache', 'mustache'],
    ['artefact', 'artifact'], ['artefacts', 'artifacts'], ['mould', 'mold'], ['moulds', 'molds'], ['mouldy', 'moldy'],
    ['moult', 'molt'], ['plough', 'plow'], ['ploughs', 'plows'], ['kerb', 'curb'], ['kerbside', 'curbside'], ['gaol', 'jail'],
    ['gaoler', 'jailer'], ['paediatric', 'pediatric'], ['paediatrician', 'pediatrician'], ['encyclopaedia', 'encyclopedia'],
    ['anaesthetic', 'anesthetic'], ['orthopaedic', 'orthopedic'], ['mum', 'mom'], ['mums', 'moms'], ['maths', 'math'],
    ['gramme', 'gram'], ['grammes', 'grams'], ['kilogramme', 'kilogram'], ['kilogrammes', 'kilograms'], ['sulphur', 'sulfur'],
    ['omelette', 'omelet'], ['omelettes', 'omelets'], ['annexe', 'annex'], ['chilli', 'chili'], ['chillies', 'chilies'],
    ['liquorice', 'licorice'], ['mediaeval', 'medieval'], ['nought', 'naught'], ['pedlar', 'peddler'], ['smoulder', 'smolder'],
    ['speciality', 'specialty'], ['specialities', 'specialties'], ['towards', 'toward'], ['afterwards', 'afterward'],
    ['upwards', 'upward'], ['downwards', 'downward'], ['backwards', 'backward'], ['amongst', 'among'], ['whilst', 'while'],
    ['learnt', 'learned'], ['spelt', 'spelled'], ['spoilt', 'spoiled'], ['dreamt', 'dreamed'], ['leapt', 'leaped'],
    ['yoghurt', 'yogurt'], ['yoghurts', 'yogurts'], ['axe', 'ax'], ['sizeable', 'sizable'], ['likeable', 'likable'],
    ['loveable', 'lovable'], ['saleable', 'salable'], ['unshakeable', 'unshakable'], ['cypher', 'cipher'], ['haulier', 'hauler'],
    ['behove', 'behoove'], ['furore', 'furor'], ['mollusc', 'mollusk'], ['tranquilliser', 'tranquilizer'],
  ].forEach(([b, a]) => pair(b, a));
  // Động từ -ise → -ize (kèm -ised, -ises, -ising, -isation, -iser) và -yse → -yze
  ('organ recogn real apolog author emphas final minim maxim priorit special summar util critic custom standard central '
    + 'computer memor categor character familiar hospital item legal local mobil modern monopol normal optim penal public '
    + 'rational revolution social stabil steril subsid symbol sympath visual global capital energ fertil harmon immun jeopard '
    + 'scrutin privat patron popular digit incentiv monet personal synchron ideal general neutral pressur sanit theor vandal '
    + 'equal dramat civil colon commercial initial international marginal miniatur moistur national natural regular revital '
    + 'serial systemat union vocal crystall alphabet atom brutal canon agon antagon trivial western urban terror tantal galvan '
    + 'demoral decentral compartmental contextual conceptual metabol ostrac oxid pasteur plagiar polar professional romantic '
    + 'secular sensit stigmat accessor actual demon deodor destabil econom eulog evangel external fantas fratern hypnot '
    + 'immobil institutional internal italic lion liquid memorial mesmer militar radical random reorgan satir scandal styl '
    + 'tender victim verbal vital')
    .split(' ').forEach((s) => {
      for (const [b, a] of [['ise', 'ize'], ['ised', 'ized'], ['ises', 'izes'], ['ising', 'izing'], ['isation', 'ization'],
        ['isations', 'izations'], ['iser', 'izer'], ['isers', 'izers']]) pair(s + b, s + a);
    });
  'anal paral catal dial breathal'.split(' ').forEach((s) => {
    for (const [b, a] of [['yse', 'yze'], ['ysed', 'yzed'], ['yses', 'yzes'], ['ysing', 'yzing'], ['yser', 'yzer']]) pair(s + b, s + a);
  });

  /** Viết tắt ↔ từ đầy đủ: quy về từ đầy đủ để lỗi chính tả gần đúng vẫn nhận ra. */
  const ABBR = {
    mr: 'mister', mrs: 'missus', dr: 'doctor', st: 'street', ave: 'avenue', rd: 'road', blvd: 'boulevard', dept: 'department',
    approx: 'approximately', vs: 'versus', ok: 'okay', inc: 'incorporated', corp: 'corporation', ltd: 'limited', mt: 'mount',
    jr: 'junior', sr: 'senior',
  };
  /** Hai từ viết liền ở một bên, rời hoặc gạch nối ở bên kia. */
  const JOIN = { 'e mail': 'email', 'on line': 'online', 'web site': 'website', 'per cent': 'percent', 'o clock': 'oclock', 'any more': 'anymore' };
  const CURRENCY = { $: 'dollars', '£': 'pounds', '€': 'euros' };
  /** Đơn vị tiền chữ → { word: dạng chuẩn, cents: từ chỉ phần lẻ }, để "three dollars and fifty cents" khớp "$3.50". */
  const CENTS = {
    dollar: { word: 'dollars', cents: ['cent', 'cents'] }, dollars: { word: 'dollars', cents: ['cent', 'cents'] },
    euro: { word: 'euros', cents: ['cent', 'cents'] }, euros: { word: 'euros', cents: ['cent', 'cents'] },
    pound: { word: 'pounds', cents: ['pence', 'penny'] }, pounds: { word: 'pounds', cents: ['pence', 'penny'] },
  };
  const FILLERS = new Set(['uh', 'uhh', 'um', 'umm', 'uhm', 'er', 'erm', 'hmm', 'hm', 'mm', 'mmm', 'mhm']);

  const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
  const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const ORDINALS = {
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11,
    twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19,
    twentieth: 20, thirtieth: 30, fortieth: 40, fiftieth: 50, sixtieth: 60, seventieth: 70, eightieth: 80, ninetieth: 90, hundredth: 100,
  };
  const NUMBER_WORDS = { ...UNITS, ...TEENS, ...TENS };
  const ordinalSuffix = (n) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th');

  // Từ chức năng: không che khi điền khuyết nếu còn từ khác; lỗi ở các từ này thường do nối âm, dạng yếu
  const ARTICLES_PREPS = new Set(['a', 'an', 'the', 'in', 'on', 'at', 'to', 'of', 'for', 'with', 'by', 'from', 'about', 'into', 'onto',
    'over', 'after', 'before', 'under', 'between', 'through', 'during', 'without', 'within', 'along', 'across', 'behind', 'beyond',
    'near', 'around', 'against', 'among', 'upon', 'off', 'out', 'up', 'down', 'since', 'until', 'till', 'per', 'via', 'toward']);
  const WEAK = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us', 'them', 'my', 'your', 'his', 'its', 'our',
    'their', 'this', 'that', 'these', 'those', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did', 'have',
    'has', 'had', 'will', 'would', 'can', 'could', 'shall', 'should', 'may', 'might', 'must', 'and', 'or', 'but', 'so', 'if',
    'because', 'as', 'than', 'not', 'there', 'here', 'what', 'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'how', 'just',
    'very', 'too', 'also', 'then', 'let']);
  const isFunctionWord = (t) => ARTICLES_PREPS.has(t) || WEAK.has(t);

  // ---------- Làm sạch chữ ----------
  const SOUND_WORDS = 'laughs?|laughter|laughing|chuckles?|giggles?|applause|music|sighs?|coughs?|clears? throat|inaudible|'
    + 'crosstalk|silence|pause|beeps?|noise|static|phone rings?|ringing|door (?:opens|closes)|background noise|sneezes?|footsteps';
  const SOUND_RE = new RegExp(`\\[[^\\]\\n]{0,60}\\]|♪[^♪\\n]{0,300}♪?|\\((?:${SOUND_WORDS})\\)`, 'gi');
  const INAUDIBLE_RE = /[[(]\s*inaudible\s*[\])]/i;

  /** Bỏ định dạng Markdown, thẻ HTML; nháy cong → nháy thẳng; gạch ngang trong từ → '-'. */
  function cleanMarkup(text) {
    return String(text ?? '').normalize('NFC')
      .replace(/[‘’ʼ`´\u2032\uFF07]/g, "'")
      .replace(/[“”„«»]/g, '"')
      .replace(/(\p{L})[‐‑‒–−](\p{L})/gu, '$1-$2')
      .replace(/…/g, '...')
      .replace(/<\/?[a-z][^>]{0,200}>/gi, ' ')
      .replace(/\*\*|__|==|~~|`/g, '')
      .replace(/(^|[^\p{L}\p{N}])[*_]+(?=[\p{L}\p{N}])/gu, '$1')
      .replace(/([\p{L}\p{N}.,!?'")])[*_]+(?=[^\p{L}\p{N}]|$)/gu, '$1');
  }

  /** Chữ hiển thị của một câu: bỏ định dạng, thẻ âm thanh, nhãn người nói ở đầu (W:, **M:**). */
  function displayText(text) {
    return cleanMarkup(text).replace(SOUND_RE, ' ')
      .replace(/^\s*(?:[A-Z]{1,2}\d?|Man|Woman|Narrator)\s*:\s+/, '')
      .replace(/\s+/g, ' ').trim();
  }

  /** Từ hiển thị (tách theo khoảng trắng, giữ dấu câu): chỉ số w của normalize trỏ vào mảng này. */
  const words = (text) => { const t = displayText(text); return t ? t.split(' ') : []; };
  const hasAlnum = (s) => /[\p{L}\p{N}]/u.test(s);
  const letters = (s) => (String(s).match(/[\p{L}\p{N}]/gu) || []).length;
  const wordCount = (s) => words(s).filter(hasAlnum).length;

  const asTok = (x) => (typeof x === 'string' ? { t: x } : { t: x.t, ...(x.alt ? { alt: x.alt.slice() } : {}) });

  /** Một mảnh (đã chữ thường, không còn dấu câu hai đầu) → các từ đã mở co rút. */
  function expand(w) {
    const hit = Object.prototype.hasOwnProperty.call(CONTRACTIONS, w) ? CONTRACTIONS[w] : null;
    if (hit) return hit.map(asTok);
    if (!w.includes("'")) return [{ t: w }];
    let m = w.match(/^(.+)n't$/);
    if (m) return [...expand(m[1]), { t: 'not' }];
    m = w.match(/^(.+)'(ll|ve|re|m|d)$/);
    if (m) return [...expand(m[1]), asTok({ ll: 'will', ve: 'have', re: 'are', m: 'am', d: WOULD_HAD }[m[2]])];   // I'd've = I would have
    m = w.match(/^(.+)'s$/);
    if (m && S_STEMS.has(m[1])) return [{ t: m[1] }, asTok(IS_HAS)];
    if (m && !m[1].includes("'")) return [{ t: `${m[1]}s`, cliticS: m[1] }];   // giữ 'daniels' cho sở hữu cách, lưu cliticS để so khớp is/has
    return [{ t: w.replace(/'/g, '') }];
  }

  const numStr = (s) => String(s).replace(/,/g, '');
  const leadingAposOf = (raw) => {
    const k = raw.replace(/'+$/g, '');
    return Object.prototype.hasOwnProperty.call(LEADING_APOS, k) ? LEADING_APOS[k] : null;
  };

  /** Một từ hiển thị → các từ chuẩn hoá (chưa gộp số, chưa đổi Anh → Mỹ). */
  function piecesOf(chunk) {
    if (/^\(\s*[A-Da-d]\s*\)[.:]?$/.test(chunk)) return [];          // nhãn lựa chọn (A)–(D) của Part 1–2: không phải lời
    const rawS = chunk.toLowerCase()
      .replace(/^[^\p{L}\p{N}$£€&']+/u, '').replace(/[^\p{L}\p{N}%&']+$/u, '');
    const leadHit = leadingAposOf(rawS);
    if (leadHit) return leadHit.map(asTok);
    const s = rawS.replace(/^'+|'+$/g, '');
    if (!s) return [];
    if (s === '&') return [{ t: 'and' }];
    let m = s.match(/^([$£€])(\d[\d,]*(?:\.\d+)?)$/);
    if (m) return [{ t: numStr(m[2]) }, { t: CURRENCY[m[1]] }];
    m = s.match(/^(\d[\d,]*(?:\.\d+)?)%$/);
    if (m) return [{ t: numStr(m[1]) }, { t: 'percent' }];
    m = s.match(/^(\d{1,2}):(\d{2})(?:([ap])\.?m\.?)?$/);
    if (m) {
      const toks = [{ t: String(Number(m[1])) }, { t: m[2] === '00' ? 'oclock' : String(Number(m[2])) }];
      if (m[3]) toks.push({ t: `${m[3]}m` });
      return toks;
    }
    const out = [];
    const DOTTED_ABBR = /^(?:\p{L}{1,2}\.)+\p{L}\.?$/u;
    const splitParts = s.split(/(?:[-/‐‑‒–—−]+|(?<=\p{L})(?:[,;:?!"]+|\.{2,})(?=\p{L}))/u);
    for (let part of splitParts) {
      if (!part) continue;
      if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(part)) part = numStr(part);
      if (/^[\p{L}.]+$/u.test(part) && part.includes('.')) {
        if (DOTTED_ABBR.test(part) || /^\p{L}+\.$/u.test(part)) part = part.replace(/\./g, '');   // a.m. → am, U.S. → us, Mr. → mr
        else {
          for (const sub of part.split(/\.+/)) {
            if (sub) out.push(...expand(sub));
          }
          continue;
        }
      }
      part = part.replace(/[^\p{L}\p{N}'.&]/gu, '').replace(/(?<!\d)\.|\.(?!\d)/g, '');
      const partLead = leadingAposOf(part);
      if (partLead) { out.push(...partLead.map(asTok)); continue; }
      part = part.replace(/^'+|'+$/g, '');
      if (!part) continue;
      if (part.includes('&')) {
        part.split('&').forEach((x, k) => { if (k) out.push({ t: 'and' }); if (x) out.push(...expand(x)); });
        continue;
      }
      out.push(...expand(part));
    }
    return out;
  }

  /** Gộp chuỗi số viết bằng chữ bắt đầu ở toks[i]: { value, ordinal, end } hoặc null. */
  function parseNumber(toks, i) {
    let j = i, total = 0, cur = 0, last = null, any = false;
    if (toks[j] && toks[j].t === 'a' && toks[j + 1] && (toks[j + 1].t === 'hundred' || toks[j + 1].t === 'thousand')) { cur = 1; last = 'unit'; j += 1; }
    while (j < toks.length) {
      const w = toks[j].t;
      if (w === 'zero') { if (last || any) break; return { value: 0, ordinal: false, end: j + 1 }; }
      if (w in UNITS) { if (last === 'unit' || last === 'teen') break; cur += UNITS[w]; last = 'unit'; any = true; j += 1; continue; }
      if (w in TEENS) { if (last && !['hundred', 'thousand', 'and'].includes(last)) break; cur += TEENS[w]; last = 'teen'; any = true; j += 1; continue; }
      if (w in TENS) { if (last && !['hundred', 'thousand', 'and'].includes(last)) break; cur += TENS[w]; last = 'tens'; any = true; j += 1; continue; }
      if (w === 'hundred') {
        if (!(cur % 100 >= 1 && cur % 100 <= 19 && cur < 100 && (last === 'unit' || last === 'teen'))) break;
        cur *= 100; last = 'hundred'; any = true; j += 1; continue;
      }
      if (w === 'thousand') {
        if (!(cur >= 1 && cur <= 999) || last === 'thousand') break;
        total += cur * 1000; cur = 0; last = 'thousand'; any = true; j += 1; continue;
      }
      if (w === 'and' && (last === 'hundred' || last === 'thousand') && toks[j + 1] && (toks[j + 1].t in NUMBER_WORDS || toks[j + 1].t in ORDINALS)) {
        last = 'and'; j += 1; continue;
      }
      if (w in ORDINALS) {
        const o = ORDINALS[w];
        const okAfter = !last || ['hundred', 'thousand', 'and'].includes(last) || (last === 'tens' && o < 10);
        if (!okAfter) break;
        return { value: total + cur + o, ordinal: true, end: j + 1 };
      }
      break;
    }
    if (!any) return null;
    if (last === 'and') j -= 1;
    return { value: total + cur, ordinal: false, end: j };
  }

  /** Từ hiển thị → từ chuẩn hoá có chỉ số; dùng cho cả câu gốc và chữ người học gõ. */
  function tokens(text) {
    const ws = words(text);
    let toks = [];
    ws.forEach((chunk, w) => { if (hasAlnum(chunk) || chunk.includes('&')) for (const x of piecesOf(chunk)) toks.push({ ...x, w, n: 1 }); });
    // Từ viết rời ↔ viết liền (e-mail = email)
    const joined = [];
    for (let k = 0; k < toks.length; k++) {
      const a = toks[k], b = toks[k + 1];
      const key = b ? JOIN[`${a.t} ${b.t}`] : null;
      if (key) { joined.push({ t: key, w: a.w, n: b.w - a.w + b.n }); k += 1; } else joined.push(a);
    }
    toks = joined;
    // Số viết chữ → chữ số; số thứ tự → 1st, 2nd…
    const out = [];
    for (let k = 0; k < toks.length;) {
      const num = (toks[k].t in NUMBER_WORDS || toks[k].t in ORDINALS || toks[k].t === 'a') ? parseNumber(toks, k) : null;
      if (num) {
        const last = toks[num.end - 1];
        out.push({ t: num.ordinal ? `${num.value}${ordinalSuffix(num.value)}` : String(num.value), w: toks[k].w, n: last.w - toks[k].w + last.n });
        k = num.end;
        continue;
      }
      out.push(toks[k]);
      k += 1;
    }
    // Tiền lẻ đọc đủ chữ: "three dollars and fifty cents" = $3.50 (số, dollars, [and], 1–99, cents) → 3.50 dollars
    const money = [];
    for (let k = 0; k < out.length; k++) {
      const [a, c, d, e, f] = [out[k], out[k + 1], out[k + 2], out[k + 3], out[k + 4]];
      const cur = c && CENTS[c.t];
      if (cur && /^\d+$/.test(a.t)) {
        const hasAnd = d && d.t === 'and';
        const num = hasAnd ? e : d, unit = hasAnd ? f : e;
        if (num && unit && /^\d{1,2}$/.test(num.t) && Number(num.t) > 0 && cur.cents.includes(unit.t)) {
          const lastIdx = hasAnd ? k + 4 : k + 3;
          money.push({ t: `${a.t}.${num.t.padStart(2, '0')}`, w: a.w, n: Math.max(1, unit.w - a.w) });
          money.push({ t: cur.word, w: unit.w, n: unit.n || 1 });
          k = lastIdx;
          continue;
        }
      }
      money.push(a);
    }
    out.length = 0;
    out.push(...money);
    const res = [];
    for (const x of out) {
      const t = (Object.prototype.hasOwnProperty.call(ABBR, x.t) && ABBR[x.t]) || (Object.prototype.hasOwnProperty.call(BRIT_AM, x.t) && BRIT_AM[x.t]) || x.t;
      if (FILLERS.has(t)) continue;
      const tok = { t, w: x.w };
      if (x.n > 1) tok.n = x.n;
      if (x.alt) tok.alt = x.alt.map((a) => BRIT_AM[a] || a);
      if (x.cliticS) tok.cliticS = x.cliticS;
      res.push(tok);
    }
    return res;
  }

  /** Chuẩn hoá để chấm: mảng từ (chữ thường, không dấu câu, co rút mở, số thành chữ số, chính tả Mỹ, không từ đệm). */
  function normalize(text, opts = {}) {
    const toks = tokens(text);
    return opts.detail ? toks : toks.map((x) => x.t);
  }

  // ---------- So khớp từng từ ----------
  /** Khoảng cách chỉnh sửa ký tự có hoán vị liền kề (OSA): "teh" ↔ "the" là 1. Ba hàng đệm dùng lại, không cấp phát mỗi lần. */
  let rowA = new Int32Array(64), rowB = new Int32Array(64), rowC = new Int32Array(64);
  function osa(a, b) {
    const n = a.length, m = b.length;
    if (!n) return m;
    if (!m) return n;
    if (m + 1 > rowA.length) { rowA = new Int32Array(m + 1); rowB = new Int32Array(m + 1); rowC = new Int32Array(m + 1); }
    let p2 = rowA, p1 = rowB, cur = rowC;
    for (let j = 0; j <= m; j++) { p1[j] = j; p2[j] = 0; }
    for (let i = 1; i <= n; i++) {
      cur[0] = i;
      const ai = a.charCodeAt(i - 1), ap = i > 1 ? a.charCodeAt(i - 2) : -1;
      for (let j = 1; j <= m; j++) {
        const bj = b.charCodeAt(j - 1);
        let v = p1[j - 1] + (ai === bj ? 0 : 1);
        if (p1[j] + 1 < v) v = p1[j] + 1;
        if (cur[j - 1] + 1 < v) v = cur[j - 1] + 1;
        if (j > 1 && ai === b.charCodeAt(j - 2) && ap === bj && p2[j - 2] + 1 < v) v = p2[j - 2] + 1;
        cur[j] = v;
      }
      const t = p2; p2 = p1; p1 = cur; cur = t;
    }
    return p1[m];
  }
  /** Độ giống ký tự 0–1 (1 − khoảng cách / độ dài dài hơn). */
  /** Hai từ khác nhau đủ giống để coi là lỗi chính tả (không xét từ có chữ số; độ dài chênh nhiều thì khỏi tính). */
  function isTypo(a, b) {
    const la = a.length, lb = b.length, max = Math.max(la, lb);
    if (Math.abs(la - lb) > (1 - PARAMS.TYPO) * max || /\d/.test(a) || /\d/.test(b)) return false;
    return 1 - osa(a, b) / max >= PARAMS.TYPO;
  }
  /** Tập chữ cái a–z của một từ (bit): mỗi lần sửa đổi tối đa 2 bit, nên lệch nhiều bit thì chắc chắn không phải lỗi chính tả. */
  function letterMask(t) {
    let m = 0;
    for (let k = 0; k < t.length; k++) { const c = t.charCodeAt(k) - 97; if (c >= 0 && c < 26) m |= 1 << c; }
    return m;
  }
  const popcount = (x) => { let n = 0; while (x) { x &= x - 1; n += 1; } return n; };

  const same = (a, b) => a.t === b.t || (!!a.alt && a.alt.includes(b.t)) || (!!b.alt && b.alt.includes(a.t))
    || (!!a.alt && !!b.alt && a.alt.some((x) => b.alt.includes(x)));
  const toToks = (x) => (Array.isArray(x) ? x.map((y, k) => (typeof y === 'string' ? { t: y, w: k } : y)) : tokens(x));

  function op(kind, r, t, i) {
    const o = { op: kind, ref: r ? r.t : null, typed: t ? t.t : null, i };
    if (r && r.w != null) { o.w = r.w; if (r.n > 1) o.n = r.n; }
    if (t && t.w != null) o.tw = t.w;
    return o;
  }

  /**
   * So hai dãy từ bằng quy hoạch động (Levenshtein theo từ có truy vết). Chi phí: đúng 0, lỗi chính tả 0,5, thay 1, thiếu 1,
   * thừa 1; bằng chi phí thì chọn đường có nhiều từ đúng hơn (hai từ đổi chỗ: một đúng, một thiếu, một thừa).
   * ref, typed: chuỗi (chuẩn hoá bằng normalize) hoặc mảng từ. opts.typo = false: không xét lỗi chính tả (chế độ chữ cái đầu).
   * Mỗi bước: { op, ref, typed, i (chỉ số từ của câu gốc; với 'ins' là chỗ chèn), w, n (từ hiển thị của câu gốc), tw (của chữ gõ) }.
   */
  function alignWords(ref, typed, opts = {}) {
    const R = toToks(ref), T = toToks(typed);
    const n = R.length, m = T.length, W = m + 1;
    const useTypo = opts.typo !== false;
    // Mỗi chữ một số: cặp chữ giống nhau (từ lặp lại trong câu) chỉ so một lần
    const ids = new Map();
    const idOf = (t) => { let v = ids.get(t); if (v === undefined) { v = ids.size; ids.set(t, v); } return v; };
    const rid = Int32Array.from(R, (x) => idOf(x.t)), tid = Int32Array.from(T, (x) => idOf(x.t));
    const rAlt = Uint8Array.from(R, (x) => (x.alt ? 1 : 0)), tAlt = Uint8Array.from(T, (x) => (x.alt ? 1 : 0));
    const K = ids.size;
    const word = [...ids.keys()];
    const mask = Int32Array.from(word, letterMask);
    const pair = new Int8Array(K * K).fill(-1);   // theo cặp chữ: 1 lỗi chính tả, 2 thay
    const kind = new Int8Array(n * m);            // theo ô: 0 đúng, 1 lỗi chính tả, 2 thay
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < m; j++) {
        let v;
        if (rAlt[i] || tAlt[j] ? same(R[i], T[j]) : rid[i] === tid[j]) v = 0;
        else if (!useTypo) v = 2;
        else {
          const k = rid[i] * K + tid[j];
          v = pair[k];
          if (v < 0) {
            const a = word[rid[i]], b = word[tid[j]];
            const allowed = Math.floor((1 - PARAMS.TYPO) * Math.max(a.length, b.length) + 1e-9);
            v = popcount(mask[rid[i]] ^ mask[tid[j]]) > 2 * allowed ? 2 : isTypo(a, b) ? 1 : 2;
            pair[k] = v;
          }
        }
        kind[i * m + j] = v;
      }
    }
    const kindOf = (i, j) => kind[i * m + j];
    // Chi phí nhân đôi để là số nguyên: đúng 0, lỗi chính tả 1, thay, thiếu, thừa 2. Bằng chi phí: nhiều từ đúng hơn, rồi
    // cặp thay có nhiều chữ cái chung hơn (gõ "cold" cho "call the": "call" sai, "the" thiếu; không phải ngược lại)
    const COST = [0, 1, 2];
    const size = (n + 1) * W;
    const cost = new Int32Array(size), good = new Int32Array(size), share = new Int32Array(size), back = new Uint8Array(size);
    for (let i = 1; i <= n; i++) { cost[i * W] = 2 * i; back[i * W] = 1; }
    for (let j = 1; j <= m; j++) { cost[j] = 2 * j; back[j] = 2; }
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const kd = kindOf(i - 1, j - 1);
        const x = i * W + j, d = x - W - 1, u = x - W, l = x - 1;
        let bc = cost[d] + COST[kd], bg = good[d] + (kd === 0 ? 1 : 0), bs = share[d] + (kd === 0 ? 0 : popcount(mask[rid[i - 1]] & mask[tid[j - 1]])), bb = 0;
        let c = cost[u] + 2, g = good[u], s = share[u];
        if (c < bc || (c === bc && (g > bg || (g === bg && s > bs)))) { bc = c; bg = g; bs = s; bb = 1; }
        c = cost[l] + 2; g = good[l]; s = share[l];
        if (c < bc || (c === bc && (g > bg || (g === bg && s > bs)))) { bc = c; bg = g; bs = s; bb = 2; }
        cost[x] = bc; good[x] = bg; share[x] = bs; back[x] = bb;
      }
    }
    const ops = [];
    for (let i = n, j = m; i > 0 || j > 0;) {
      const b = i > 0 && j > 0 ? back[i * W + j] : i > 0 ? 1 : 2;
      if (b === 0) {
        ops.push({ ...op(['ok', 'typo', 'sub'][kindOf(i - 1, j - 1)], R[i - 1], T[j - 1], i - 1), j: j - 1 });
        i -= 1; j -= 1;
      } else if (b === 1) { ops.push(op('del', R[i - 1], null, i - 1)); i -= 1; } else { ops.push({ ...op('ins', null, T[j - 1], i), j: j - 1 }); j -= 1; }
    }
    return relaxOclock(reconcileCliticS(reconcileDigits(ops.reverse()), R, T), R, T);
  }

  /**
   * Hợp nhất `<stem>'s` ↔ `<stem> is|has` ở cả 2 chiều (ref↔typed) mà không phá sở hữu cách (`Daniel's` ↔ `Daniels`).
   * Lưu ý `it's` thuộc `S_STEMS` nên không mang `cliticS` và `"its"` vẫn không khớp `"it's"`.
   */
  function reconcileCliticS(ops, R, T) {
    const out = [];
    const isAux = (tok) => tok && (tok.t === 'is' || tok.t === 'has');
    for (let k = 0; k < ops.length;) {
      if (ops[k].op === 'ok') { out.push(ops[k]); k += 1; continue; }
      let matched = false;
      for (const len of [2, 3]) {
        if (k + len > ops.length) continue;
        const win = ops.slice(k, k + len);
        if (win.some((o) => o.op === 'ok')) continue;
        const rOps = win.filter((o) => o.op !== 'ins');
        const tOps = win.filter((o) => o.op !== 'del');
        if (rOps.length === 1 && tOps.length === 2) {
          const rTok = R[rOps[0].i], t0 = T[tOps[0].j], t1 = T[tOps[1].j];
          if (rTok && rTok.cliticS && t0 && t0.t === rTok.cliticS && isAux(t1)) {
            out.push({ ...rOps[0], op: 'ok', typed: `${t0.t} ${t1.t}`, tw: t0.w });
            k += len; matched = true; break;
          }
        } else if (rOps.length === 2 && tOps.length === 1) {
          const r0 = R[rOps[0].i], r1 = R[rOps[1].i], tTok = T[tOps[0].j];
          if (tTok && tTok.cliticS && r0 && r0.t === tTok.cliticS && isAux(r1)) {
            out.push({ ...rOps[0], op: 'ok', typed: r0.t, tw: tTok.w });
            out.push({ ...rOps[1], op: 'ok', typed: r1.t, tw: tTok.w });
            k += len; matched = true; break;
          }
        }
      }
      if (!matched) { out.push(ops[k]); k += 1; }
    }
    return out;
  }

  const isDigit = (t) => t != null && (/^\d+$/.test(t) || t === 'oh');
  const isSingle = (t) => /^\d$/.test(t) || t === 'oh';
  const digitsOf = (list) => list.map((t) => (t === 'oh' ? '0' : t)).join('');
  /** Hai bên đọc cùng một dãy chữ số nhưng chia khác nhau (và rõ ràng là cùng một cách đọc)? */
  function sameDigitRun(refs, typs) {
    if (!refs.length || !typs.length || digitsOf(refs) !== digitsOf(typs) || !/\d/.test(refs.join('') + typs.join(''))) return false;
    // Đọc từng chữ số (số phòng, điện thoại, mã): ít nhất ba chữ số đọc rời ở một bên
    if ([refs, typs].some((side) => side.length >= 3 && side.every(isSingle))) return true;
    // Năm đọc hai nửa: 2026 = twenty twenty-six, 2005 = twenty oh five
    const half = (side) => (side.length === 2 && /^(?:18|19|20)$/.test(side[0]) && /^\d\d$/.test(side[1]))
      || (side.length === 3 && /^(?:18|19|20)$/.test(side[0]) && side[1] === 'oh' && /^\d$/.test(side[2]));
    const year = (side) => side.length === 1 && /^(?:18|19|20)\d\d$/.test(side[0]);
    return (year(refs) && half(typs)) || (year(typs) && half(refs));
  }
  /**
   * Số đọc khác cách chia nhưng cùng chữ số (204 = two oh four, 555-1234 = năm số rời, 2026 = twenty twenty-six): các bước sai liền
   * nhau toàn là số mà hai bên ghép lại bằng nhau thì tính đúng. Chỉ nâng điểm khi chữ số khớp tuyệt đối, không bao giờ hạ.
   */
  function reconcileDigits(ops) {
    const out = [];
    for (let k = 0; k < ops.length;) {
      const dig = (o) => o.op !== 'ok' && (o.ref == null || isDigit(o.ref)) && (o.typed == null || isDigit(o.typed));
      if (!dig(ops[k])) { out.push(ops[k]); k += 1; continue; }
      let e = k;
      while (e < ops.length && dig(ops[e])) e += 1;
      const win = ops.slice(k, e);
      if (sameDigitRun(win.filter((o) => o.ref != null).map((o) => o.ref), win.filter((o) => o.typed != null).map((o) => o.typed))) {
        for (const o of win) if (o.ref != null) out.push({ ...o, op: 'ok', typed: o.typed ?? o.ref });
      } else out.push(...win);
      k = e;
    }
    return out;
  }
  /** "o'clock" đứng ngay sau một số là từ tuỳ chọn: bên có bên không (6:00 p.m. = 6 pm = six pm) thì bỏ qua, không tính thiếu hay thừa. */
  function relaxOclock(ops, R, T) {
    const numeric = (x) => !!x && /^\d+$/.test(x.t);
    // Chỉ số lấy từ chính bước (del: o.i của câu gốc; ins: o.j của chữ gõ), không đếm lại: reconcileDigits đã gộp các bước
    const out = [];
    for (const o of ops) {
      if (o.op === 'del' && R[o.i] && R[o.i].t === 'oclock' && numeric(R[o.i - 1])) continue;
      if (o.op === 'ins' && T[o.j] && T[o.j].t === 'oclock' && numeric(T[o.j - 1])) continue;
      if (o.j != null) { const { j, ...rest } = o; out.push(rest); } else out.push(o);
    }
    return out;
  }

  /**
   * Điểm của một lần chép: ratio = (đúng + ½ lỗi chính tả) / số từ, lấy số lớn hơn giữa số từ của câu và số từ đã gõ: gõ thừa
   * tính như một từ sai, gõ lặp cả câu không thể đạt 100%; hai từ đổi chỗ (một thiếu, một thừa) vẫn chỉ là một lỗi.
   * wer = (thay + thiếu + thừa + chính tả) / số từ. free: số từ thừa không trừ điểm.
   */
  function score(ops, { free = 0 } = {}) {
    const c = { ok: 0, typo: 0, sub: 0, del: 0, ins: 0 };
    for (const o of ops || []) c[o.op] = (c[o.op] || 0) + 1;
    const total = c.ok + c.typo + c.sub + c.del;
    return {
      total, correct: c.ok, typo: c.typo, missing: c.del, extra: c.ins, wrong: c.sub,
      wer: total ? (c.sub + c.del + c.ins + c.typo) / total : (c.ins ? 1 : 0),
      ratio: total ? (c.ok + c.typo / 2) / (total + Math.max(0, c.ins - free - c.del)) : (c.ins ? 0 : 1),
    };
  }

  /** Chữ cái (hoặc chữ số) đầu của một từ hiển thị, chữ thường; không có thì ''. */
  const firstChar = (w) => { const m = String(w).match(/[\p{L}\p{N}]/u); return m ? m[0].toLowerCase() : ''; };

  /** Chế độ chữ cái đầu: nhận diện từ co rút (có dấu nháy hoặc nằm trong CONTRACTIONS/LEADING_APOS). */
  function isContractionWord(chunk) {
    const raw = String(chunk || '').toLowerCase().replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '');
    if (!raw) return false;
    if (leadingAposOf(raw)) return true;
    const key = raw.replace(/^'+|'+$/g, '');
    if (!key) return false;
    if (Object.prototype.hasOwnProperty.call(CONTRACTIONS, key)) return true;
    return key.includes("'") && /^(.+)(?:n't|'(?:ll|ve|re|m|d|s))$/.test(key);
  }
  /** Các dãy chữ cái đầu mở rộng hợp lệ của một từ co rút (vd. "I'm" → [['i','a']], "John's" → [['j','i'],['j','h']]). */
  function contractionLetterSeqs(chunk) {
    const toks = tokens(chunk);
    if (!toks.length || toks.length > 6) return [];
    let seqs;
    if (toks.length === 1 && toks[0].cliticS) {
      const c = firstChar(toks[0].cliticS);
      seqs = c ? [[c, 'i'], [c, 'h']] : [];
    } else {
      seqs = [[]];
      for (const tok of toks) {
        const opts = [...new Set([firstChar(tok.t), ...(tok.alt || []).map(firstChar)].filter(Boolean))];
        if (!opts.length) return [];
        const next = [];
        for (const s of seqs) {
          for (const ch of opts) {
            if (next.length >= 16) break;
            next.push([...s, ch]);
          }
        }
        seqs = next;
      }
    }
    const seen = new Set();
    return seqs.filter((s) => {
      const k = s.join('');
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  function alignFirstDp(R, T) {
    const n = R.length, m = T.length, W = m + 1;
    const size = (n + 1) * W;
    const cost = new Int32Array(size), good = new Int32Array(size);
    const kind = new Uint8Array(size);    // 0: 1-1, 1: del, 2: ins, 3: 1-to-k, 4: k-to-1
    const span = new Uint8Array(size);    // độ dài k (hoặc 1 với 1-1 ok, 0 với sub)
    for (let i = 1; i <= n; i++) { cost[i * W] = 2 * i; kind[i * W] = 1; }
    for (let j = 1; j <= m; j++) { cost[j] = 2 * j; kind[j] = 2; }
    const oneOk = (r, t) => r.ch === t.t
      || r.alts.some((s) => s.length === 1 && s[0] === t.t)
      || (t.isCont && t.seqs.some((s) => s.length === 1 && s[0] === r.ch));
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const x = i * W + j;
        const ok1 = oneOk(R[i - 1], T[j - 1]);
        let bc = cost[x - W - 1] + (ok1 ? 0 : 2), bg = good[x - W - 1] + (ok1 ? 1 : 0), bk = 0, bs = ok1 ? 1 : 0;
        let c = cost[x - W] + 2, g = good[x - W];
        if (c < bc || (c === bc && g > bg)) { bc = c; bg = g; bk = 1; bs = 0; }
        c = cost[x - 1] + 2; g = good[x - 1];
        if (c < bc || (c === bc && g > bg)) { bc = c; bg = g; bk = 2; bs = 0; }
        // 1-đối-k: từ gốc là co rút, người học gõ chữ cái đầu dạng mở rộng
        for (const seq of R[i - 1].alts) {
          const k = seq.length;
          if (k < 2 || j < k) continue;
          let hit = true;
          for (let p = 0; p < k; p++) if (T[j - k + p].t !== seq[p]) { hit = false; break; }
          if (!hit) continue;
          c = cost[(i - 1) * W + (j - k)]; g = good[(i - 1) * W + (j - k)] + 1;
          if (c < bc || (c === bc && g > bg)) { bc = c; bg = g; bk = 3; bs = k; }
        }
        // k-đối-1: câu gốc mở rộng, người học gõ đúng một từ co rút thật
        if (T[j - 1].isCont) {
          for (const seq of T[j - 1].seqs) {
            const k = seq.length;
            if (k < 2 || i < k) continue;
            let hit = true;
            for (let p = 0; p < k; p++) if (R[i - k + p].ch !== seq[p]) { hit = false; break; }
            if (!hit) continue;
            c = cost[(i - k) * W + (j - 1)]; g = good[(i - k) * W + (j - 1)] + k;
            if (c < bc || (c === bc && g > bg)) { bc = c; bg = g; bk = 4; bs = k; }
          }
        }
        cost[x] = bc; good[x] = bg; kind[x] = bk; span[x] = bs;
      }
    }
    const ops = [];
    for (let i = n, j = m; i > 0 || j > 0;) {
      const x = i * W + j;
      const bk = i > 0 && j > 0 ? kind[x] : i > 0 ? 1 : 2;
      if (bk === 0) {
        ops.push(op(span[x] ? 'ok' : 'sub', { t: R[i - 1].ch, w: R[i - 1].w }, { t: T[j - 1].t, w: T[j - 1].w }, i - 1));
        i -= 1; j -= 1;
      } else if (bk === 1) {
        ops.push(op('del', { t: R[i - 1].ch, w: R[i - 1].w }, null, i - 1));
        i -= 1;
      } else if (bk === 2) {
        ops.push(op('ins', null, { t: T[j - 1].t, w: T[j - 1].w }, i));
        j -= 1;
      } else if (bk === 3) {
        const k = span[x];
        const txt = T.slice(j - k, j).map((t) => t.t).join('');
        ops.push(op('ok', { t: R[i - 1].ch, w: R[i - 1].w }, { t: txt, w: T[j - k].w }, i - 1));
        i -= 1; j -= k;
      } else {
        const k = span[x];
        for (let p = k - 1; p >= 0; p--) {
          ops.push(op('ok', { t: R[i - k + p].ch, w: R[i - k + p].w }, { t: R[i - k + p].ch, w: T[j - 1].w }, i - k + p));
        }
        i -= k; j -= 1;
      }
    }
    return { ops: ops.reverse(), cost: cost[n * W + m], good: good[n * W + m] };
  }
  /**
   * Chế độ chữ cái đầu hỗ trợ co rút 2 chiều (1-đối-1, 1-đối-k từ gốc co rút, k-đối-1 chỉ khi token gõ là từ co rút thật).
   */
  function alignFirstMode(refWords, typed) {
    const R = [];
    refWords.forEach((w, k) => {
      if (!piecesOf(w).length || !firstChar(w)) return;
      const isCont = isContractionWord(w);
      R.push({ w: k, ch: firstChar(w), alts: isCont ? contractionLetterSeqs(w) : [] });
    });
    const chunks = displayText(typed).split(' ').filter(hasAlnum);
    if (chunks.length > 1) {
      const T = chunks.map((c, k) => {
        const isCont = isContractionWord(c);
        return { t: firstChar(c), w: k, isCont, seqs: isCont ? contractionLetterSeqs(c) : [] };
      });
      return alignFirstDp(R, T).ops;
    }
    const single = chunks[0] || '';
    const isCont = isContractionWord(single) && single.length > 1;
    const tLetters = single.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').split('').map((t) => ({ t, w: 0, isCont: false, seqs: [] }));
    if (!isCont) return alignFirstDp(R, tLetters).ops;
    const tCont = [{ t: firstChar(single), w: 0, isCont: true, seqs: contractionLetterSeqs(single) }];
    const byCont = alignFirstDp(R, tCont);
    if (single.includes("'")) return byCont.ops;
    const byLetters = alignFirstDp(R, tLetters);
    return (byLetters.cost < byCont.cost || (byLetters.cost === byCont.cost && byLetters.good > byCont.good)) ? byLetters.ops : byCont.ops;
  }

  const bareWord = (w) => String(w).replace(/^[^\p{L}\p{N}$£€]+|[^\p{L}\p{N}%]+$/gu, '');

  /**
   * Chấm một câu theo chế độ: 'full' gõ hết, 'first' chỉ gõ chữ cái đầu mỗi từ, 'cloze' gõ các từ bị che (theo thứ tự).
   * marks: một mục cho mỗi từ hiển thị { word, k, status: 'ok' | 'typo' | 'wrong' | 'missing' | 'given' | 'plain', typed, refs };
   * extras: từ gõ thừa { after: chỉ số từ đứng trước (−1: đầu câu), typed }.
   */
  function compare(text, typed, { mode = 'full', ratio = 0.25, seed = 0 } = {}) {
    const ws = words(text);
    const typedWs = words(typed);
    let ops, blanks = null;
    if (mode === 'first') {
      ops = alignFirstMode(ws, typed);
    } else if (mode === 'cloze') {
      blanks = maskForMode(text, 'cloze', ratio, seed).blanks;
      const R = [];
      for (const k of blanks) for (const x of tokens(ws[k])) R.push({ ...x, w: k, n: 1 });
      ops = alignWords(R, tokens(typed), { typo: true });
    } else {
      ops = alignWords(tokens(text), tokens(typed), { typo: true });
    }
    const blankSet = new Set(blanks || []);
    const marks = ws.map((word, k) => ({ word, k, status: mode === 'cloze' && !blankSet.has(k) ? 'given' : 'plain', typed: [], refs: [], ops: [] }));
    for (const o of ops) {
      if (o.op === 'ins' || o.w == null) continue;
      for (let k = o.w; k < o.w + (o.n || 1) && k < marks.length; k++) marks[k].ops.push(o);
    }
    const typedWord = (o) => (mode === 'first' ? o.typed : typedWs[o.tw] != null ? bareWord(typedWs[o.tw]) : o.typed);
    for (const mk of marks) {
      if (mk.ops.length) {
        const kinds = new Set(mk.ops.map((o) => o.op));
        mk.status = kinds.has('sub') ? 'wrong'
          : kinds.has('del') ? (kinds.has('ok') || kinds.has('typo') ? 'wrong' : 'missing')
            : kinds.has('typo') ? 'typo' : 'ok';
        mk.typed = [...new Set(mk.ops.filter((o) => o.typed != null && o.op !== 'ok').map(typedWord))];
        mk.refs = mk.ops.map((o) => o.ref);
      }
      delete mk.ops;
    }
    // Điền khuyết: gõ luôn cả từ đang hiện sẵn (vd. "I'm" khi "I" hiện sẵn + "am" bị che) thì không tính thừa
    const given = new Set(mode === 'cloze' ? tokens(text).map((x) => x.t) : []);
    const isGivenExtra = (o) => mode === 'cloze' && o.op === 'ins' && given.has(o.typed);
    const extras = [];
    ops.forEach((o, k) => {
      if (o.op !== 'ins' || isGivenExtra(o)) return;
      let after = -1;
      for (let j = k - 1; j >= 0; j--) if (ops[j].w != null) { after = ops[j].w + (ops[j].n || 1) - 1; break; }
      extras.push({ after, typed: typedWord(o) });
    });
    const free = ops.filter(isGivenExtra).length;
    return { ops, score: score(ops, { free }), marks, extras, mode, blanks };
  }

  /** Từ nghe sai của một lần chép (chữ hiển thị của câu gốc, chữ thường): để ghi tiến độ, thống kê. */
  function wrongWords(result) {
    return [...new Set((result && result.marks ? result.marks : [])
      .filter((m) => ['wrong', 'missing', 'typo'].includes(m.status))
      .map((m) => bareWord(m.word).toLowerCase()).filter(Boolean))];
  }

  /**
   * Loại lỗi của một từ (mục marks của compare): 'numbers' số, 'endings' âm cuối -s, -ed, -ing, 'proper' tên riêng,
   * 'function' từ chức năng (nối âm, dạng yếu), 'other'. first: từ đứng đầu câu (viết hoa không có nghĩa là tên riêng).
   */
  function errorClass(mark, first = false) {
    if (!mark || !['wrong', 'missing', 'typo'].includes(mark.status)) return null;
    const refs = mark.refs && mark.refs.length ? mark.refs : normalize(mark.word);
    if (refs.some((t) => /\d/.test(t))) return 'numbers';
    const typed = normalize((mark.typed || []).join(' '));
    const ending = (a, b) => a !== b && a.startsWith(b) && /^(s|es|ed|d|ing)$/.test(a.slice(b.length));
    if (refs.some((r) => typed.some((t) => ending(r, t) || ending(t, r)))) return 'endings';
    const bare = String(mark.word).replace(/^[^\p{L}\p{N}]+/u, '');
    if (!first && /^\p{Lu}/u.test(bare) && !/^I(?:'|$)/.test(bare)) return 'proper';
    if (refs.length && refs.every(isFunctionWord)) return 'function';
    return 'other';
  }
  const ERROR_LABELS = Object.freeze({
    endings: 'Âm cuối (-s, -ed, -ing)', numbers: 'Số', proper: 'Tên riêng', function: 'Từ chức năng (nối âm, dạng yếu)', other: 'Từ khác',
  });

  // ---------- Tách câu ----------
  const SEGMENTER = (() => {
    try { return typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en', { granularity: 'sentence' }) : null; } catch { return null; }
  })();
  // Viết tắt luôn ghép với câu sau; ghép khi câu sau là số; ghép khi câu sau viết thường hoặc là số (có thể kết câu)
  const ABBR_ALWAYS = /(?:^|[\s("'])(?:mr|mrs|ms|dr|prof|mt|vs|e\.g|i\.e|approx|dept|fig|est)\.$/i;
  const ABBR_NUMBERED = /(?:^|[\s("'])(?:no|nos|vol|pp?|ch|sec|tel|ext)\.$/i;
  const ABBR_SOFT = /(?:^|[\s("'])(?:inc|ltd|co|corp|jr|sr|st|ave|rd|blvd|etc|a\.m|p\.m|u\.s|u\.k|u\.s\.a)\.["')\]]*$/i;

  function regexSplit(t) {
    const out = [];
    const re = /(\.{3}|[.!?…]+)(["'”’)\]]*)(\s+)(?=["'“‘(\[]?[\p{Lu}\p{N}])/gu;
    let start = 0, m;
    while ((m = re.exec(t))) {
      const end = m.index + m[1].length + m[2].length;
      out.push(t.slice(start, end));
      start = end + m[3].length;
    }
    out.push(t.slice(start));
    return out;
  }

  function mergeParts(parts, hasUpper) {
    const out = [];
    for (const p of parts) {
      const prev = out[out.length - 1];
      if (prev != null) {
        const head = p.replace(/^["'“‘(\[]+/, '');
        const lower = /^\p{Ll}/u.test(head), digit = /^\p{N}/u.test(head);
        if (ABBR_ALWAYS.test(prev) || (ABBR_NUMBERED.test(prev) && digit) || (ABBR_SOFT.test(prev) && (lower || digit)) || (hasUpper && lower)) {
          out[out.length - 1] = `${prev} ${p}`;
          continue;
        }
      }
      out.push(p);
    }
    return out;
  }

  /** Câu trong một đoạn chữ (đã bỏ định dạng): Intl.Segmenter rồi ghép lại sau viết tắt; không có Segmenter thì regex. */
  function sentencesOf(text, { segmenter = true } = {}) {
    const t = String(text).replace(/\s+/g, ' ').trim();
    if (!t) return [];
    const parts = (segmenter && SEGMENTER ? Array.from(SEGMENTER.segment(t), (x) => x.segment) : regexSplit(t))
      .map((p) => p.trim()).filter(Boolean);
    return mergeParts(parts, /\p{Lu}/u.test(t));
  }

  const SPEAKER_WORDS = new Set(['man', 'woman', 'men', 'women', 'narrator', 'speaker', 'host', 'interviewer', 'interviewee', 'guest',
    'announcer', 'customer', 'agent', 'clerk', 'caller', 'receptionist', 'manager', 'presenter', 'reporter', 'operator', 'assistant',
    'student', 'teacher', 'professor', 'doctor', 'nurse', 'patient', 'waiter', 'waitress', 'guide', 'driver', 'passenger', 'employee',
    'boss', 'secretary', 'representative', 'officer', 'chef', 'pharmacist', 'librarian', 'attendant', 'instructor', 'coach']);
  const NOT_SPEAKERS = new Set(['NOTE', 'ANSWER', 'QUESTION', 'TRANSCRIPT', 'SCRIPT', 'PART', 'TIME', 'DATE', 'TIP', 'KEY']);

  /** Nhãn người nói ở đầu dòng: **W:**, **Woman:**, W:, M1:, Man:, JOHN:; trả về { speaker, rest } hoặc null. */
  function speakerOf(line) {
    let m = line.match(/^\*\*\s*([^*:\n]{1,20}?)\s*:\s*\*\*\s*/) || line.match(/^\*\*\s*([^*:\n]{1,20}?)\s*\*\*\s*:\s*/)
      || line.match(/^__\s*([^_:\n]{1,20}?)\s*:\s*__\s*/);
    if (m) return { speaker: m[1].trim(), rest: line.slice(m[0].length) };
    m = line.match(/^([A-Z][A-Za-z]{0,19}(?:\s?\d)?|[A-Z]{2,20}(?:\s[A-Z]{2,20})?)\s*:\s+(?=\S)/);
    if (!m) return null;
    const name = m[1].trim();
    const code = name.replace(/\s/g, '');
    const ok = /^[A-Z]{1,2}\d?$/.test(code) || SPEAKER_WORDS.has(name.toLowerCase().replace(/\s?\d$/, ''))
      || (/^[A-Z]{2,}(?:\s[A-Z]{2,})?$/.test(name) && !NOT_SPEAKERS.has(name));
    return ok ? { speaker: name, rest: line.slice(m[0].length) } : null;
  }

  /** Đoạn lời thoại → lượt (mỗi lượt nói, mỗi lựa chọn (A)–(D), mỗi đoạn văn cách bằng dòng trống là một lượt). */
  function units(text) {
    const out = [];
    let cur = null;
    for (const raw of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
      let line = raw.trim().replace(/^#{1,6}\s+/, '').replace(/^>(?!>)\s*/, '');
      // Dòng trống, hoặc dòng chỉ có thẻ âm thanh ([Music]): hết lượt
      if (!line || !hasAlnum(cleanMarkup(line).replace(SOUND_RE, ' '))) { cur = null; continue; }
      let speaker = null, start = false;
      const lead = line.match(/^(?:>>|[-–—•]\s|\*\s)\s*/);
      if (lead) { line = line.slice(lead[0].length); start = true; }
      const sp = speakerOf(line);
      if (sp) { speaker = sp.speaker; line = sp.rest; start = true; } else if (/^\(\s*[A-Da-d]\s*\)/.test(line)) start = true;
      if (start || !cur) { cur = { speaker, text: line }; out.push(cur); } else cur.text += ` ${line}`;
    }
    return out;
  }

  /**
   * Lời thoại → câu. Lượt nói (**W:**, W:, Man:, "- ", ">>") bắt đầu câu mới và đặt speaker; lựa chọn (A)–(D) của Part 1–2
   * là câu riêng; bỏ thẻ âm thanh [music], (laughs), ♪…♪, [inaudible] (cờ 'sound', 'inaudible'); bỏ đậm, nghiêng Markdown.
   * Mỗi câu: { text, speaker?, flags?, unit } (unit: chỉ số lượt; câu cùng lượt mới được gộp khi quá ngắn).
   * opts.segmenter = false: dùng regex dự phòng (trình duyệt không có Intl.Segmenter).
   */
  function splitSentences(text, opts = {}) {
    const res = [];
    units(text).forEach((u, unit) => {
      const marked = cleanMarkup(u.text);
      const flags = [];
      if (INAUDIBLE_RE.test(marked)) flags.push('inaudible');
      const stripped = marked.replace(SOUND_RE, ' ');
      if (stripped !== marked && !flags.length) flags.push('sound');
      for (const s of sentencesOf(stripped, opts)) {
        if (!hasAlnum(s)) continue;
        res.push({ text: s, ...(u.speaker ? { speaker: u.speaker } : {}), ...(flags.length ? { flags: flags.slice() } : {}), unit });
      }
    });
    return res;
  }

  /** Gộp câu dưới minWords từ vào câu kề cùng lượt (câu sau, hết câu sau thì câu trước). */
  function mergeShort(list, minWords) {
    const out = [];
    const join = (a, b) => ({ ...a, text: `${a.text} ${b.text}`, ...((a.flags || b.flags) ? { flags: [...new Set([...(a.flags || []), ...(b.flags || [])])] } : {}) });
    let carry = null;
    for (let k = 0; k < list.length; k++) {
      let s = list[k];
      if (carry) { if (carry.unit === s.unit) s = join(carry, s); else out.push(carry); carry = null; }
      const next = list[k + 1];
      const short = wordCount(s.text) < minWords;
      if (short && next && next.unit === s.unit) { carry = s; continue; }
      if (short && out.length && out[out.length - 1].unit === s.unit) { out.push(join(out.pop(), s)); continue; }
      out.push(s);
    }
    if (carry) out.push(carry);
    return out;
  }

  const END_SENT_RE = /[.?!…]["')\]”’]*$/;

  /** Tách câu quá maxWords từ theo điểm ngắt nghỉ & cân đối; giữ nguyên nếu kết thúc bằng dấu kết câu rõ và ≤ softWordLimit. */
  function splitLong(s, maxWords, minWords, minChars, strict = false) {
    const wc = wordCount(s.text);
    if (wc <= maxWords) return [s];
    if (!strict && END_SENT_RE.test(s.text.trim()) && wc <= softWordLimit(maxWords) && s.text.length <= 380) return [s];
    const re = /([;:—–]|,)\s+|\s+(?=(?:and|but|so|because|which|who|that|when|while|although|though|if|or|where|since|until|unless)\s)/gi;
    const pickBest = (floorWords) => {
      let best = null, m;
      re.lastIndex = 0;
      while ((m = re.exec(s.text))) {
        const p = m[1] || '';
        const pos = m.index + m[0].length;
        const left = s.text.slice(0, m.index + (p ? 1 : 0)).trim(), right = s.text.slice(pos).trim();
        const lw = wordCount(left), rw = wordCount(right);
        if (left.length < minChars || right.length < minChars || lw < floorWords || rw < floorWords) continue;
        const bonus = /[;:—–]/.test(p) ? 60 : p === ',' ? 40 : 20;
        const score = bonus - Math.abs(lw - rw) * 4;
        if (!best || score > best.score) best = { left, right, score };
      }
      return best;
    };
    const best = pickBest(Math.max(minWords, 4)) || pickBest(minWords);
    if (!best) return [s];
    return [...splitLong({ ...s, text: best.left }, maxWords, minWords, minChars, strict), ...splitLong({ ...s, text: best.right }, maxWords, minWords, minChars, strict)];
  }

  const r3 = (x) => Math.round(x * 1000) / 1000;
  const PAUSE_CHARS = 6;   // khoảng nghỉ giữa hai câu, quy ra số ký tự khi chia thời lượng

  /**
   * Lời thoại (chuỗi, hoặc mảng chuỗi: mỗi chuỗi một nhóm lượt riêng) → câu chép. Có thời lượng thì mốc nội suy theo tỉ lệ
   * số ký tự trên đoạn [start + pad, end − pad] (mặc định cả tệp), confidence 0,3; không có thì câu chỉ có chữ (giọng máy).
   * opts: { duration, start, end, pad, maxWords, minWords, minClauseChars, merge, split, strict, segmenter }.
   */
  function segmentsFromTranscript(transcript, opts = {}) {
    const list = Array.isArray(transcript) ? transcript : [transcript];
    let sents = [];
    let base = 0;
    for (const t of list) {
      const ss = splitSentences(t, opts);
      let top = -1;
      for (const s of ss) { sents.push({ ...s, unit: base + s.unit }); top = Math.max(top, s.unit); }
      base += top + 1;
    }
    if (opts.merge !== false) sents = mergeShort(sents, opts.minWords ?? PARAMS.MIN_WORDS);
    if (opts.split !== false) {
      sents = sents.flatMap((s) => splitLong(s, opts.maxWords ?? PARAMS.MAX_WORDS, opts.minWords ?? PARAMS.MIN_WORDS, opts.minClauseChars ?? PARAMS.MIN_CLAUSE_CHARS, !!opts.strict));
    }
    const pad = Number(opts.pad) || 0;
    const dur = Number(opts.duration);
    const from = Math.max(0, Number(opts.start) || 0) + pad;
    const to = (opts.end != null && Number.isFinite(Number(opts.end)) ? Number(opts.end) : dur) - pad;
    const timed = Number.isFinite(to) && to > from;
    const weights = sents.map((s) => letters(s.text) + PAUSE_CHARS);
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    return sents.map((s, i) => {
      const seg = { i };
      if (timed) {
        const a = from + ((to - from) * acc) / total;
        acc += weights[i];
        const b = from + ((to - from) * acc) / total;
        seg.start = r3(a);
        seg.end = Math.max(r3(b), r3(seg.start + 0.001));
      }
      seg.text = s.text;
      if (s.speaker) seg.speaker = s.speaker;
      if (timed) seg.confidence = 0.3;
      if (s.flags) seg.flags = s.flags;   // chỉ để báo (TA.dictations không lưu trường này)
      return seg;
    });
  }

  // ---------- Khoảng lặng ----------
  const dbToLin = (db) => Math.pow(10, db / 20);
  const linToDb = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);

  /**
   * Khoảng lặng trong PCM mono (Float32, −1…1): RMS từng cửa sổ `win` giây; ngưỡng `threshold` (dBFS) hoặc tự tính
   * (8% RMS của mức nói, tức phân vị 95, nhưng không dưới 2 lần nền nhiễu, phân vị 10); khoảng ≥ minSilence giây.
   * Trả về [{ start, end, dur, mid }] theo thời gian (kể cả khoảng lặng ở đầu, cuối tệp); mảng có thêm .threshold (dBFS).
   * Tệp gần như im lặng (mức nói dưới −60 dBFS) thì trả về [].
   */
  function silenceBoundaries(samples, sampleRate, opts = {}) {
    const win = opts.win ?? 0.02, minSilence = opts.minSilence ?? 0.3;
    const total = samples ? samples.length : 0;
    const out = [];
    if (!total || !(sampleRate > 0)) return Object.assign(out, { threshold: null });
    const W = Math.max(1, Math.round(win * sampleRate));
    const frames = Math.ceil(total / W);
    const rms = new Float64Array(frames);
    for (let f = 0; f < frames; f++) {
      const a = f * W, b = Math.min(total, a + W);
      let s = 0;
      for (let k = a; k < b; k++) { const v = samples[k]; s += v * v; }
      rms[f] = Math.sqrt(s / Math.max(1, b - a));
    }
    let thr;
    if (Number.isFinite(opts.threshold)) thr = dbToLin(opts.threshold);
    else {
      const sorted = Array.from(rms).sort((x, y) => x - y);
      const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
      const lo = pct(0.1), hi = pct(0.95);
      if (hi < dbToLin(-60)) return Object.assign(out, { threshold: null });
      thr = Math.max(0.08 * hi, 2 * lo, dbToLin(-70));
      if (thr > 0.5 * hi) thr = Math.sqrt(Math.max(lo, dbToLin(-90)) * hi);   // nhiễu nền cao: lấy giữa nền và mức nói (thang dB)
    }
    const silent = new Uint8Array(frames);
    for (let f = 0; f < frames; f++) silent[f] = rms[f] < thr ? 1 : 0;
    for (let f = 1; f < frames - 1; f++) if (!silent[f] && silent[f - 1] && silent[f + 1]) silent[f] = 1;   // tiếng lách cách lẻ không cắt khoảng lặng
    const dur = total / sampleRate;
    for (let f = 0; f < frames;) {
      if (!silent[f]) { f += 1; continue; }
      let g = f;
      while (g < frames && silent[g]) g += 1;
      const start = (f * W) / sampleRate, end = Math.min(dur, (g * W) / sampleRate);
      if (end - start >= minSilence - 1e-9) out.push({ start: r3(start), end: r3(end), dur: r3(end - start), mid: r3((start + end) / 2) });
      f = g;
    }
    return Object.assign(out, { threshold: Math.round(linToDb(thr) * 10) / 10 });
  }

  /**
   * Mốc từng câu từ khoảng lặng: câu đầu bắt đầu sau khoảng lặng đầu tệp, câu cuối kết thúc trước khoảng lặng cuối; N − 1 ranh
   * giới chọn bằng quy hoạch động trong các khoảng lặng giữa, ưu tiên khoảng lặng dài và gần vị trí ước theo tỉ lệ số ký tự
   * (không đủ khoảng lặng thì ranh giới còn lại nội suy). Câu có độ dài thời gian lệch hơn 40% so với độ dài chữ bị gắn cờ.
   * Trả về [{ start, end, confidence (0,7 theo khoảng lặng · 0,4 có cờ · 0,3 nội suy), flag }] cùng thứ tự với sentences.
   */
  function fitBoundaries(silences, sentences, duration) {
    const texts = (sentences || []).map((s) => (typeof s === 'string' ? s : s && s.text) || '');
    const N = texts.length;
    if (!N) return [];
    const sil = (silences || []).filter((s) => s && s.end > s.start).slice().sort((x, y) => x.start - y.start);
    const D = Number.isFinite(duration) && duration > 0 ? duration : Math.max(0, ...sil.map((s) => s.end));
    let a = 0, b = D;
    const lead = sil.find((s) => s.start <= 0.05);
    if (lead) a = lead.end;
    const tail = [...sil].reverse().find((s) => s.end >= D - 0.05 && s !== lead);
    if (tail && tail.start > a) b = tail.start;
    const inner = sil.filter((s) => s !== lead && s !== tail && s.start > a && s.end < b);
    const w = texts.map((t) => letters(t) + PAUSE_CHARS);
    const totalW = w.reduce((x, y) => x + y, 0) || 1;
    const expected = [];
    let acc = 0;
    for (let k = 0; k < N - 1; k++) { acc += w[k]; expected.push(a + ((b - a) * acc) / totalW); }
    const avg = Math.max(0.5, (b - a) / N);
    const maxDur = Math.max(0.001, ...inner.map((s) => s.dur));
    const M = inner.length, K = N - 1, SKIP = -1;
    const gain = (k, j) => inner[j].dur / maxDur - (0.5 * Math.abs(inner[j].mid - expected[k])) / avg;
    // f[k][j]: điểm tốt nhất khi đã đặt k ranh giới và xét j khoảng lặng đầu; how: 0 bỏ khoảng lặng, 1 gán, 2 bỏ ranh giới
    const f = Array.from({ length: K + 1 }, () => new Float64Array(M + 1));
    const how = Array.from({ length: K + 1 }, () => new Uint8Array(M + 1));
    for (let k = 1; k <= K; k++) { f[k][0] = f[k - 1][0] + SKIP; how[k][0] = 2; }
    for (let k = 0; k <= K; k++) {
      for (let j = 1; j <= M; j++) {
        let best = f[k][j - 1], h = 0;
        if (k > 0) {
          const g = f[k - 1][j - 1] + gain(k - 1, j - 1);
          if (g > best) { best = g; h = 1; }
          const s = f[k - 1][j] + SKIP;
          if (s > best) { best = s; h = 2; }
        }
        f[k][j] = best; how[k][j] = h;
      }
    }
    const pick = new Array(K).fill(null);
    for (let k = K, j = M; k > 0;) {
      const h = how[k][j];
      if (j > 0 && h === 0) j -= 1;
      else if (h === 1) { pick[k - 1] = inner[j - 1]; k -= 1; j -= 1; } else k -= 1;
    }
    // Ranh giới: theo khoảng lặng (cuối câu trước, đầu câu sau) hoặc nội suy giữa hai ranh giới đã biết
    const ends = new Array(N), starts = new Array(N), guessed = new Array(N).fill(false);
    starts[0] = Math.max(0, a - 0.1);
    ends[N - 1] = Math.min(D, b + 0.1);
    for (let k = 0; k < K; k++) {
      const s = pick[k];
      if (s) { ends[k] = Math.min(s.start + 0.1, s.mid); starts[k + 1] = Math.max(s.end - 0.1, s.mid); continue; }
      let lo = k - 1; while (lo >= 0 && !pick[lo]) lo -= 1;
      let hi = k + 1; while (hi < K && !pick[hi]) hi += 1;
      const t0 = lo >= 0 ? pick[lo].mid : a, t1 = hi < K ? pick[hi].mid : b;
      let sw = 0, upto = 0;
      for (let q = lo + 1; q <= hi; q++) { sw += w[q]; if (q <= k) upto += w[q]; }
      const t = t0 + ((t1 - t0) * upto) / (sw || 1);
      ends[k] = t; starts[k + 1] = t;
      guessed[k] = true; guessed[k + 1] = true;
    }
    return texts.map((_, k) => {
      const start = r3(starts[k]), end = r3(Math.max(ends[k], starts[k] + 0.05));
      const timeShare = (end - start) / Math.max(0.001, b - a), charShare = w[k] / totalW;
      const off = Math.abs(timeShare - charShare) / charShare;
      const flag = N > 1 && off > 0.4 ? `độ dài thời gian lệch ${Math.round(off * 100)}% so với độ dài chữ` : '';
      return { start, end, confidence: guessed[k] ? 0.3 : flag ? 0.4 : 0.7, flag };
    });
  }

  /**
   * Mốc câu theo khoảng lặng: câu (có hoặc chưa có mốc) phủ cả tệp → bản sao với start, end, confidence mới (và `flag` khi
   * lệch tỉ lệ). opts.duration: thời lượng tệp (mặc định: mốc cuối của câu hoặc khoảng lặng).
   */
  function refineSegments(segments, silences, opts = {}) {
    const segs = Array.isArray(segments) ? segments : [];
    if (!segs.length) return [];
    const D = Number.isFinite(opts.duration) && opts.duration > 0 ? opts.duration
      : Math.max(0, ...segs.map((s) => Number(s.end) || 0), ...(silences || []).map((s) => s.end));
    const fit = fitBoundaries(silences, segs, D);
    return segs.map((s, k) => {
      const out = { ...s, start: fit[k].start, end: fit[k].end, confidence: fit[k].confidence };
      if (fit[k].flag) out.flag = fit[k].flag; else delete out.flag;
      return out;
    });
  }

  // ---------- Gợi ý, che từ ----------
  const textOf = (segment) => (typeof segment === 'string' ? segment : (segment && segment.text) || '');
  const maskWord = (w, keepFirst = false) => {
    let seen = false;
    return w.replace(/[\p{L}\p{N}]/gu, (ch) => { if (keepFirst && !seen) { seen = true; return ch; } seen = true; return '•'; });
  };

  /**
   * Gợi ý tăng dần cho một câu: 1 số từ và `•••` theo số chữ; 2 thêm chữ cái đầu; 3 nghe chậm (0,6×) kèm chữ cái đầu;
   * 4 hiện cả câu. Trả về { level, words, mask, slow?, speed?, reveal? }.
   */
  function hintsFor(segment, level) {
    const text = textOf(segment);
    const ws = words(text);
    const lv = Math.max(1, Math.min(4, Math.floor(Number(level) || 1)));
    const n = ws.filter((w) => piecesOf(w).length).length;
    if (lv >= 4) return { level: 4, words: n, mask: ws.join(' '), reveal: true };
    const mask = ws.map((w) => (hasAlnum(w) ? maskWord(w, lv >= 2) : w)).join(' ');
    return lv === 3 ? { level: 3, words: n, mask, slow: true, speed: 0.6 } : { level: lv, words: n, mask };
  }

  function hashStr(s) {
    let h = 2166136261;
    for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Từ phải gõ theo chế độ: 'full' mọi từ; 'first' mọi từ, chỉ gõ chữ cái đầu (answers); 'cloze' che round(ratio × số từ)
   * từ, ưu tiên từ nội dung, rồi từ chức năng khác, mạo từ và giới từ chỉ khi không còn từ nào khác; cùng câu, ratio, seed
   * thì cùng kết quả. Trả về { mode, ratio, blanks (chỉ số từ hiển thị), display (câu đã che), answers }.
   */
  function maskForMode(segment, mode = 'full', ratio = 0.25, seed = 0) {
    const text = textOf(segment);
    const ws = words(text);
    const scorable = [];
    ws.forEach((w, k) => { if (piecesOf(w).length) scorable.push(k); });
    let blanks = scorable;
    if (mode === 'cloze') {
      const r = Math.max(0.05, Math.min(1, Number(ratio) || 0.25));
      const want = Math.max(1, Math.min(scorable.length, Math.round(r * scorable.length)));
      const rand = rng(hashStr(text) ^ Math.imul((Number(seed) || 0) + 1, 2654435761) ^ Math.round(r * 100));
      const tier = (k) => {
        const ts = normalize(ws[k]);
        return ts.every((t) => ARTICLES_PREPS.has(t)) ? 2 : ts.every(isFunctionWord) ? 1 : 0;
      };
      const keyed = scorable.map((k) => ({ k, tier: tier(k), r: rand() }));
      keyed.sort((x, y) => x.tier - y.tier || x.r - y.r);
      blanks = keyed.slice(0, want).map((x) => x.k).sort((x, y) => x - y);
    }
    const set = new Set(blanks);
    const display = ws.map((w, k) => {
      if (mode === 'first') return set.has(k) ? maskWord(w, true) : w;
      if (mode === 'cloze') return set.has(k) ? maskWord(w) : w;
      return w;
    }).join(' ');
    const answers = mode === 'first' ? blanks.map((k) => firstChar(ws[k])) : blanks.map((k) => ws[k]);
    return { mode, ratio: mode === 'cloze' ? ratio : null, blanks, display, answers };
  }

  // ---------- Lịch trong lượt ----------
  /**
   * Học lại nối tiếp trong một lượt (như thẻ quên ở trang Ôn tập): câu chép chưa đạt PASS quay lại sau 3–5 câu khác, đến khi
   * đạt PASS hai lần. queue: [{ i, relearn?, ok? }]; idx: vị trí câu vừa chép; rand: 0–1 (mặc định Math.random()).
   * Trả về { queue (mảng mới), requeued, at }.
   */
  function schedule(queue, idx, ratio, rand = Math.random()) {
    const q = Array.isArray(queue) ? queue.slice() : [];
    const item = q[idx];
    if (!item) return { queue: q, requeued: false, at: -1 };
    const good = Number(ratio) >= PARAMS.PASS;
    const ok = (item.relearn ? item.ok || 0 : 0) + (good ? 1 : 0);
    const more = item.relearn ? ok < 2 : !good;
    if (!more) return { queue: q, requeued: false, at: -1 };
    const gap = 3 + Math.min(2, Math.floor(Number(rand) * 3));
    const at = Math.min(q.length, idx + 1 + gap);
    q.splice(at, 0, { i: item.i, relearn: true, ok });
    return { queue: q, requeued: true, at };
  }

  /** Câu hiệu lực: mốc và chữ người học tự sửa (overrides) đè lên câu gốc; chữ gốc giữ ở original. */
  function effective(rec, seg) {
    const o = rec && rec.overrides && rec.overrides[seg.i] ? rec.overrides[seg.i] : {};
    return {
      ...seg, start: o.start ?? seg.start, end: o.end ?? seg.end, text: o.text || seg.text, original: seg.text,
      edited: !!o.text, retimed: o.start != null || o.end != null,
    };
  }

  /** Tiến độ của một bài: { total, attempted, done (best ≥ PASS), pct, avg, wrong: [i chưa đạt], fresh: [i chưa chép] }. */
  function progressOf(rec) {
    const segs = rec && Array.isArray(rec.segments) ? rec.segments : [];
    const p = rec && rec.progress && typeof rec.progress === 'object' ? rec.progress : {};
    let attempted = 0, done = 0, sum = 0;
    const wrong = [], fresh = [];
    for (const s of segs) {
      const x = p[s.i];
      if (!x || !x.tries) { fresh.push(s.i); continue; }
      attempted += 1;
      const best = Number(x.best) || 0;
      sum += best;
      if (best >= PARAMS.PASS) done += 1; else wrong.push(s.i);
    }
    return { total: segs.length, attempted, done, pct: segs.length ? Math.round((done / segs.length) * 100) : 0, avg: attempted ? sum / attempted : null, wrong, fresh };
  }

  // ---------- Nguồn từ bài nghe ----------
  const squash = (t) => normalize(t).join(' ');
  const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

  /**
   * Nguồn tạo bài chép từ một bài nghe có âm thanh và lời thoại: câu có `audio` + `transcript` (Part 1–2), đoạn có `audio` với
   * lời thoại chung của các câu (Part 3–4), hoặc tệp nghe cả phần của đề thi thử (`exam.listening`) khi có mốc câu (`cues`).
   * Gom theo tệp nghe; lời thoại giống nhau (nhiều câu cùng một hội thoại) chỉ lấy một lần.
   * Trả về [{ key, title, audio, range?: [start, end | null], passage?, part, nos, transcripts: [{ text, nos }] }].
   */
  function sourcesFromExercise(ex) {
    if (!ex || !Array.isArray(ex.questions)) return [];
    const passages = new Map((Array.isArray(ex.passages) ? ex.passages : []).filter((p) => p && p.id).map((p) => [p.id, p]));
    const L = ex.exam && ex.exam.listening && typeof ex.exam.listening === 'object' ? ex.exam.listening : null;
    // Băng có mốc câu: một tệp cả đề (audio + cues) hoặc mỗi Part một tệp (tapes); mốc tìm theo số câu (và Part của băng)
    const tracks = [];
    if (L && typeof L.audio === 'string' && L.audio) tracks.push({ audio: L.audio, part: '', cues: L.cues });
    if (L && Array.isArray(L.tapes)) for (const t of L.tapes) if (t && typeof t.audio === 'string' && t.audio) tracks.push({ audio: t.audio, part: String(t.part || ''), cues: t.cues });
    for (const t of tracks) t.at = new Map((Array.isArray(t.cues) ? t.cues : []).filter((c) => c && Number.isFinite(c.start)).map((c) => [c.no, c.start]));
    const trackOf = (q) => tracks.find((t) => t.at.has(q.no) && (!t.part || t.part === String(q.part || '')));
    const groups = new Map();
    const order = [];
    const scopePart = /^[1-4]$/.test(String(ex.scope)) ? String(ex.scope) : '';
    const isDirections = (p) => /^(?:directions|huong-dan)/.test(p.id);
    for (const q of ex.questions) {
      const text = q && typeof q.transcript === 'string' ? q.transcript.trim() : '';
      if (!text) continue;
      const psg = q.passage ? passages.get(q.passage) : null;
      // Lời thoại là của cả đoạn: băng của đoạn đi trước; tệp riêng của câu thường chỉ là lời đọc câu hỏi
      const psgAudio = psg && !isDirections(psg) && typeof psg.audio === 'string' ? psg.audio : '';
      const audio = psgAudio || (typeof q.audio === 'string' && q.audio) || '';
      const sig = squash(text);
      let key;
      let track = null;
      if (audio) key = `a:${audio}`;
      else if ((track = trackOf(q))) {
        const same = order.find((g) => g.track === track && g.transcripts.some((t) => t.sig === sig));
        key = same ? same.key : `x:${q.no}`;
      } else continue;
      let g = groups.get(key);
      if (!g) {
        g = { key, audio: audio || track.audio, track, passage: psg ? psg.id : null, passageTitle: psg && psg.title ? psg.title : '', part: '', nos: [], transcripts: [] };
        groups.set(key, g);
        order.push(g);
      }
      if (q.no != null) g.nos.push(q.no);
      if (!g.part) g.part = q.part ? String(q.part) : scopePart;
      const t = g.transcripts.find((x) => x.sig === sig);
      if (t) { if (q.no != null) t.nos.push(q.no); } else g.transcripts.push({ text, sig, nos: q.no != null ? [q.no] : [] });
    }
    // Băng có mốc: đoạn của nhóm = từ mốc câu đầu của nhóm tới mốc câu đầu của nhóm sau cùng băng
    for (const tr of tracks) {
      const mine = order.filter((g) => g.track === tr).sort((x, y) => tr.at.get(x.nos[0]) - tr.at.get(y.nos[0]));
      mine.forEach((g, k) => { g.range = [tr.at.get(g.nos[0]), k + 1 < mine.length ? tr.at.get(mine[k + 1].nos[0]) : null]; });
    }
    return order.map((g) => {
      const nos = g.nos.filter((n) => Number.isFinite(n));
      const label = g.passageTitle || (nos.length === 1 ? `Câu ${nos[0]}` : nos.length ? `Câu ${Math.min(...nos)}–${Math.max(...nos)}` : 'Lời thoại');
      const out = {
        key: g.key, title: cut(`${label} · ${ex.title || 'Bài nghe'}`, 120), audio: g.audio, part: g.part, nos,
        transcripts: g.transcripts.map((t) => ({ text: t.text, nos: t.nos })),
      };
      if (g.passage) out.passage = g.passage;
      if (g.range) out.range = g.range;
      return out;
    });
  }

  /**
   * Chữ ký của bài chép tạo nhầm bởi bản cũ: câu thuộc đoạn có băng riêng nhưng bài lại lấy tệp riêng của câu (băng đọc câu hỏi)
   * cho lời thoại cả đoạn. Trả về [{ audio, texts, passageAudio }]; dùng để nhận ra bài cũ, không sửa hay xoá bài của người học.
   */
  function staleSources(ex) {
    if (!ex || !Array.isArray(ex.questions)) return [];
    const passages = new Map((Array.isArray(ex.passages) ? ex.passages : []).filter((p) => p && p.id).map((p) => [p.id, p]));
    const out = [];
    const seen = new Set();
    for (const q of ex.questions) {
      const text = q && typeof q.transcript === 'string' ? q.transcript.trim() : '';
      const psg = q && q.passage ? passages.get(q.passage) : null;
      if (!text || !psg || /^(?:directions|huong-dan)/.test(psg.id) || typeof psg.audio !== 'string' || !psg.audio) continue;
      if (typeof q.audio !== 'string' || !q.audio || q.audio === psg.audio || seen.has(q.audio)) continue;
      seen.add(q.audio);
      out.push({ audio: q.audio, texts: segmentsFromTranscript([text]).map((x) => x.text), passageAudio: psg.audio });
    }
    return out;
  }

  /** Chữ ký để nhận ra bài chép đã tạo từ cùng tệp và cùng lời thoại (khỏi tạo trùng). */
  function signature(audio, texts) {
    return `${audio || ''}|${(Array.isArray(texts) ? texts : [texts]).map(squash).join(' ')}`;
  }

  TA.dictation = {
    PARAMS, CONTRACTIONS, BRIT_AM, NUMBER_WORDS, ORDINALS, FILLERS, ERROR_LABELS,
    normalize, words, displayText, alignWords, alignFirstMode, score, compare, wrongWords, errorClass, isFunctionWord, firstChar,
    splitSentences, segmentsFromTranscript, softWordLimit, silenceBoundaries, fitBoundaries, refineSegments,
    hintsFor, maskForMode, schedule, effective, progressOf, sourcesFromExercise, staleSources, signature,
  };
})(window.TA);
