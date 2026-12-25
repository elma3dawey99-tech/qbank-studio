/**
 * ملفات المقررات (Course Files) — backend API (Google Apps Script)
 * Emergency & Critical Care Technology Department — Delta University for Science and Technology.
 * Designed by Youssef Mahrous Elmaadawy.
 *
 * Files live in the owner's Google Drive:
 *   "Course Files - ECC" / "<CODE> - <name>" / "<academic year>" / "<NN - item>" [/ "<slot>"] / files
 *                        / "PDF copies" / PDF versions of the Word and PowerPoint files (used by the export)
 * Every file carries private app tags (Drive appProperties), which are the only index the tool uses:
 *   cf=1, c=course code, y=academic year, i=item, s=slot, n=uploader, o=manual order
 *   PDF copies: cfp=1, of=<original file id>, plus the same c / y / i / s.
 * Only files with these tags can be read, converted, moved or removed through the API.
 *
 * The page (ecc-qbank.pages.dev/course-files/) talks JSON:  POST {action, token, args} -> {ok, data} | {error, message}
 *
 * Two access codes, chosen by the owner on first use and stored hashed:
 *   staff — uploads everywhere, opens and exports everything except the control-office items
 *   admin — everything, plus settings
 */

var ROOT_NAME = 'Course Files - ECC';
var BASE_YEAR = '2026-2027';               // every course starts with this folder
var MAX_FILE = 300 * 1024 * 1024;
var MAX_CHUNK = 12 * 1024 * 1024;
var MAX_READ = 8 * 1024 * 1024;
var SESSION_DAYS = 30;
var API_FILES = 'https://www.googleapis.com/drive/v3/files';
var FOLDER = 'application/vnd.google-apps.folder';
var KINDS = { pptx: 'slides', ppt: 'slides', ppsx: 'slides', pps: 'slides', docx: 'doc', doc: 'doc', pdf: 'pdf' };
var GOOGLE_TYPE = { slides: 'application/vnd.google-apps.presentation', doc: 'application/vnd.google-apps.document' };
var FILE_FIELDS = 'id,name,size,createdTime,appProperties';

/* Must match course-files/items.js: key -> [number, folder title, slots, control-office item?] */
var ITEMS = {
  spec:       [1,  'Approved Course Specification & Course Matrices', ['main'], false],
  cv:         [2,  'CV(s) of the Course Instructor(s)', ['main'], false],
  timetable:  [3,  'Course Timetable', ['main'], false],
  students:   [4,  'List of Students Enrolled in the Course', ['main'], false],
  attendance: [5,  'Attendance Sheets for Lectures and Practical Sessions', ['main'], false],
  schedule:   [6,  'Timeline for Teaching the Course Topics', ['main'], false],
  material:   [7,  'Course Material and Lectures', ['main'], false],
  activities: [8,  'Samples of Learning and Teaching Activities and Student Assignments', ['main', 'samples'], false],
  quizzes:    [9,  'Class Work Exams (Quizzes)', ['main', 'samples'], false],
  midterm:    [10, 'Midterm Exam with Model Answer', ['exam', 'answer', 'samples'], false],
  practical:  [11, 'Practical Exam with Model Answer', ['exam', 'answer', 'samples'], false],
  final:      [12, 'Final Exam with Model Answer', ['exam', 'answer'], true],
  blueprint:  [13, 'Exam Blueprint', ['main'], true],
  classwork:  [14, 'Class Work Mark List', ['main'], true],
  evaluation: [15, 'Student Course Evaluation', ['main'], false],
  reports:    [16, 'Course Reports', ['main'], false],
  results:    [17, 'Final Result and Course Statistics', ['main'], true]
};
var SLOT_FOLDER = { exam: 'Exam', answer: 'Model Answer', samples: 'Evaluated Student Samples' };

/* Must match assets/js/catalog.js */
var CATALOG = [
  ["ECC211","Foundation of the Emergency Medicine"],
  ["ECC212","Foundation of Critical Care Medicine"],
  ["ECC213","Emergency in Medicine 1"],
  ["ECC214","Pathology for Health Science Technologists"],
  ["ECC221","Respiratory Emergencies"],
  ["ECC222","Environmental Hygiene and Safety"],
  ["ECC223","Emergency in Medicine 2"],
  ["ECC224","Trauma Systems / Mechanism of Injury"],
  ["ECC311","Airway Management & Ventilation"],
  ["ECC312","Emergency Practice 1"],
  ["ECC313","Infection Control"],
  ["ECC314","Intensive Care Practice 1"],
  ["ECC321","Cardiac and Diabetic Emergencies"],
  ["ECC322","Patient Monitoring and Assessments 1"],
  ["ECC323","Emergency Practice 2"],
  ["ECC324","Patient Monitoring and Assessments 2"],
  ["ECC411","Intensive Care Practice 2"],
  ["ECC412","Emergency Pharmacology"],
  ["ECC413","Special Considerations in Emergencies & Critical Care"],
  ["ECC414","Medication Administration"],
  ["ECC421","Emergency Practice 3"],
  ["ECC422","Intensive Care Practice 3"],
  ["ECC423","Graduation Project"],
  ["ECC424","Clinical Anesthesia"],
  ["ECC425","Anesthesia Equipment"],
  ["ECC311E","Directed Studies in Intensive Care"],
  ["ECC312E","Principles of Health Care Management System"],
  ["ECC313E","Ethics and Human Rights"],
  ["ECC314E","Development and Regulation of Medical Product"],
  ["ECC411E","Quality Systems and Standards in Critical Care"],
  ["ECC412E","Hemorrhage and Shock"]
];

/* ===================== Entry points ===================== */
function doGet() { return json_({ ok: true, data: { app: 'ecc-course-files', time: Date.now() } }); }

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (x) { return json_({ error: 'input', message: 'طلب غير صالح' }); }
  try {
    var action = String(req.action || ''), args = req.args || {};
    if (PUBLIC.hasOwnProperty(action)) return json_({ ok: true, data: PUBLIC[action](args) });
    if (!API.hasOwnProperty(action)) fail_('input', 'إجراء غير معروف');
    return json_({ ok: true, data: API[action](args, session_(req.token)) });
  } catch (err) {
    if (err && err.qb) return json_({ error: err.code, message: err.message });
    console.error(err && err.stack || err);
    return json_({ error: 'server', message: 'حصل خطأ في الخادم، جرّب تاني' });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Run from the editor: once to grant the permissions and get the first-use link,
 * and again whenever the codes are forgotten (see resetCodes).
 */
function setup() {
  rootFolder_();
  var p = props_();
  if (p.getProperty('CODES')) { console.log('الأكواد متسجلة بالفعل. لو اتنست شغّل resetCodes.'); return 'ready'; }
  var key = p.getProperty('SETUP_KEY');
  if (!key) { key = hex_(24); p.setProperty('SETUP_KEY', key); }
  console.log('رابط أول استخدام (مرة واحدة): https://ecc-qbank.pages.dev/course-files/#setup=' + key);
  return key;
}

/** Run from the editor when the codes are forgotten: signs everyone out and prints a new first-use link. No file is touched. */
function resetCodes() { props_().deleteProperty('CODES'); props_().deleteProperty('SETUP_KEY'); return setup(); }

/** Health check, run from the editor: a small Word file goes through every step on the real Drive (year 2039-2040), then everything it made is trashed. */
function selfTest() {
  var log = [], me = { admin: true, name: 'selfTest' }, staff = { admin: false, name: 'selfTest' }, at = { code: 'ECC211', year: '2039-2040' };
  var step = function (name, fn) { var t = Date.now(), r = fn(); log.push(name + ': ' + (r === false ? 'FAILED' : 'ok') + ' ' + (Date.now() - t) + 'ms'); return r; };
  var part = function (name, xml) { return Utilities.newBlob('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + xml, 'application/xml', name); };
  var docx = Utilities.zip([
    part('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    part('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    part('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Self test - \u0627\u062e\u062a\u0628\u0627\u0631</w:t></w:r></w:p></w:body></w:document>')
  ]).getBytes();
  var send = function (s, item, slot) {
    var up = API.start({ code: at.code, year: at.year, item: item, slot: slot, name: 'self test.docx', size: docx.length }, s), half = 0;
    return merge_(API.chunk({ uploadId: up.uploadId, offset: half, data: Utilities.base64Encode(docx) }, s), up);
  };
  try {
    var a = step('upload', function () { var r = send(me, 'midterm', 'exam'); return r.done && r.file.id ? r : false; });
    var pdf = step('convert to PDF', function () { return API.convert({ id: a.file.id }, me); });
    step('read PDF', function () { var r = API.read({ id: pdf.id, offset: 0, length: 5 }, staff); return Utilities.newBlob(Utilities.base64Decode(r.data)).getDataAsString() === '%PDF-'; });
    Utilities.sleep(3000);
    step('list', function () { var l = API.list(at, staff); return l.length === 1 && l[0].item === 'midterm' && l[0].by === 'selfTest' && !!l[0].pdf; });
    step('counts', function () { return !!counts_().ECC211['2039-2040'].midterm; });
    step('order', function () { return API.order(merge_(at, { item: 'midterm', slot: 'exam', ids: [a.file.id] }), me); });
    step('copy to another year', function () { return API.copyItem({ code: at.code, from: at.year, to: '2038-2039', item: 'midterm' }, me).length === 1; });
    var f = step('staff upload to control', function () { var r = send(staff, 'final', 'exam'); return r.done && r.file.locked && !r.file.id ? r : false; });
    step('staff convert, no id back', function () { return !API.convert({ uploadId: f.uploadId }, staff).id; });
    step('staff cannot open control', function () { var id = JSON.parse(CacheService.getScriptCache().get('up_' + f.uploadId)).done.id; try { API.read({ id: id }, staff); return false; } catch (e) { return e.code === 'denied'; } });
    step('remove', function () { return API.remove({ id: a.file.id }, me); });
  } catch (e) { log.push('STOPPED: ' + e.message + ' ' + e.stack); }
  var p = props_();
  ['2038-2039', '2039-2040'].forEach(function (y) {
    query_(tagQuery_({ c: at.code, y: y }), 'id').forEach(function (x) { trash_([x.id]); });
    var id = p.getProperty('D_ECC211_' + y);
    if (id) trash_([id]);
    p.deleteProperty('D_ECC211_' + y); p.deleteProperty('I_ECC211_' + y);
  });
  changed_();
  console.log(log.join('\n'));
  return log;
}

/* ===================== Access ===================== */
var PUBLIC = {
  status: function () { return { ready: !!props_().getProperty('CODES') }; },

  /** First use: the owner types the two codes; needs the one-time key that setup() printed in the editor. */
  setup: function (a) {
    return withLock_(function () {
      var p = props_(), key = p.getProperty('SETUP_KEY');
      if (p.getProperty('CODES')) fail_('input', 'الأكواد متسجلة بالفعل');
      if (!key || !same_(key, str_(a.key, 60))) fail_('auth', 'رابط الإعداد غير صحيح');
      saveCodes_(a.staff, a.admin);
      p.deleteProperty('SETUP_KEY');
      return newSession_('admin', name_(a.name));
    });
  },

  login: function (a) {
    var raw = props_().getProperty('CODES');
    if (!raw) fail_('setup', 'الموقع لسه متجهزش — كلّم المسؤول');
    var cache = CacheService.getScriptCache(), fails = Number(cache.get('fails')) || 0;
    if (fails >= 25) fail_('busy', 'محاولات غلط كتير — جرّب بعد 10 دقايق');
    var c = JSON.parse(raw), code = str_(a.code, 100), name = name_(a.name);
    var role = same_(hash_(code, c.salt), c.admin) ? 'admin' : same_(hash_(code, c.salt), c.staff) ? 'staff' : '';
    if (!role) { cache.put('fails', String(fails + 1), 600); fail_('auth', 'الكود غير صحيح'); }
    return newSession_(role, name);
  }
};

function saveCodes_(staff, admin) {
  staff = str_(staff, 100); admin = str_(admin, 100);
  if (staff.length < 6 || admin.length < 6) fail_('input', 'كل كود لازم يكون 6 حروف أو أرقام على الأقل');
  if (staff === admin) fail_('input', 'الكودين لازم يكونوا مختلفين');
  var salt = hex_(32);
  props_().setProperty('CODES', JSON.stringify({ salt: salt, staff: hash_(staff, salt), admin: hash_(admin, salt), v: hex_(8) }));
}

function secret_() {
  var p = props_(), s = p.getProperty('SECRET');
  if (!s) { s = hex_(64); p.setProperty('SECRET', s); }
  return s;
}

function hash_(code, salt) {
  var h = salt + '|' + code;
  for (var i = 0; i < 300; i++) h = Utilities.base64Encode(Utilities.computeHmacSha256Signature(h, salt, Utilities.Charset.UTF_8));
  return h;
}

function sign_(text) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, secret_(), Utilities.Charset.UTF_8)); }

function newSession_(role, name) {
  var v = JSON.parse(props_().getProperty('CODES')).v;
  var body = Utilities.base64EncodeWebSafe(JSON.stringify({ r: role, n: name, v: v, x: Date.now() + SESSION_DAYS * 86400000 }), Utilities.Charset.UTF_8);
  return { token: body + '.' + sign_(body), role: role, name: name };
}

function session_(token) {
  var parts = String(token || '').split('.'), s = null;
  if (parts.length === 2 && same_(sign_(parts[0]), parts[1])) {
    try { s = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString('UTF-8')); } catch (e) {}
  }
  var codes = props_().getProperty('CODES');
  if (!s || !codes || s.x < Date.now() || s.v !== JSON.parse(codes).v) fail_('auth', 'سجّل الدخول تاني');
  return { admin: s.r === 'admin', name: s.n };
}

function admin_(s) { if (!s.admin) fail_('denied', 'الخطوة دي للمسؤول بس'); }
function open_(s, item) { if (ITEMS[item][3] && !s.admin) fail_('denied', 'بنود الكنترول بتتفتح بكود المسؤول بس'); }

/* ===================== API (needs a session) ===================== */
var API = {
  /** Everything the home page needs: file counts, academic years, term moves and "not applicable" marks. */
  overview: function (a, s) {
    var all = props_().getProperties(), years = {}, terms = {}, na = {};
    CATALOG.forEach(function (c) { years[c[0]] = yearsOf_(c[0], all); });
    for (var k in all) {
      if (k.indexOf('T_') === 0) terms[k.slice(2)] = Number(all[k]);
      if (k.indexOf('NA_') === 0 && all[k]) na[k.slice(3)] = all[k].split(',');
    }
    return { years: years, terms: terms, na: na, counts: counts_(), root: s.admin ? all.ROOT_ID || '' : '' };
  },

  /** Files of one course in one academic year. Control-office files are listed without an id for staff. */
  list: function (a, s) {
    var code = code_(a.code), year = year_(a.year);
    return listFiles_(code, year).map(function (f) { return hide_(f, s); });
  },

  start: function (a, s) {
    var code = code_(a.code), year = year_(a.year), item = item_(a.item), slot = slot_(item, a.slot);
    var name = fileName_(a.name), size = Math.round(Number(a.size));
    if (!(size > 0)) fail_('input', 'الملف ده فاضي');
    if (size > MAX_FILE) fail_('input', 'الملف أكبر من ' + Math.round(MAX_FILE / 1048576) + ' ميجا');
    var res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
      method: 'post', contentType: 'application/json; charset=UTF-8',
      headers: merge_(bearer_(), { 'X-Upload-Content-Length': String(size) }),
      payload: JSON.stringify({ name: name, parents: [itemFolder_(code, year, item, slot)], appProperties: { cf: '1', c: code, y: year, i: item, s: slot, n: s.name } }),
      muteHttpExceptions: true
    });
    var url = header_(res, 'Location');
    if (res.getResponseCode() !== 200 || !url) fail_('server', 'تعذّر بدء الرفع على Drive (' + res.getResponseCode() + ')');
    var id = hex_(32);
    CacheService.getScriptCache().put('up_' + id, JSON.stringify({ url: url, size: size, code: code, year: year, item: item, slot: slot, name: name, by: s.name }), 21600);
    return { uploadId: id };
  },

  /** Sends one piece ({uploadId, offset, data: base64}); without `data` it only asks Drive where to resume. */
  chunk: function (a, s) {
    var cache = CacheService.getScriptCache(), key = 'up_' + str_(a.uploadId, 40), raw = cache.get(key);
    if (!raw) fail_('missing', 'جلسة الرفع انتهت — ارفع الملف تاني');
    var up = JSON.parse(raw), range = 'bytes */' + up.size, bytes = null;
    if (up.done) return { done: true, file: hide_(up.done, s) };
    if (a.data) {
      bytes = Utilities.base64Decode(String(a.data));
      var off = Math.round(Number(a.offset)) || 0;
      if (!bytes.length || bytes.length > MAX_CHUNK || off < 0 || off + bytes.length > up.size) fail_('input', 'جزء غير صالح من الملف');
      range = 'bytes ' + off + '-' + (off + bytes.length - 1) + '/' + up.size;
    }
    var opt = { method: 'put', headers: { 'Content-Range': range }, muteHttpExceptions: true, followRedirects: false };
    if (bytes) { opt.payload = bytes; opt.contentType = 'application/octet-stream'; }
    var res = UrlFetchApp.fetch(up.url, opt), status = res.getResponseCode();
    if (status === 308) {
      var m = /-(\d+)$/.exec(header_(res, 'Range') || '');
      return { next: m ? Number(m[1]) + 1 : 0 };
    }
    if (status === 200 || status === 201) {
      var file = info_({
        id: JSON.parse(res.getContentText()).id, name: up.name, size: up.size, createdTime: new Date().toISOString(),
        appProperties: { i: up.item, s: up.slot, n: up.by }
      }, {});
      // Same name in the same place = a newer version. Staff can't replace a control-office file they can't open: both are kept.
      if (!ITEMS[up.item][3] || s.admin) replaceOlder_(up, file.id);
      up.done = file;
      cache.put(key, JSON.stringify(up), 3600);
      changed_();
      return { done: true, file: hide_(file, s) };
    }
    if (status === 404 || status === 410) fail_('missing', 'جلسة الرفع انتهت — ارفع الملف تاني');
    fail_('server', 'Drive رفض الجزء ده (' + status + ')');
  },

  /** Makes (or returns) the PDF copy of a Word / PowerPoint file. Takes the file id, or the upload id right after an upload (staff get no id for control-office files). */
  convert: function (a, s) {
    var id = a.id;
    if (!id && a.uploadId) {
      var raw = CacheService.getScriptCache().get('up_' + str_(a.uploadId, 40)), up = raw && JSON.parse(raw);
      if (!up || !up.done) fail_('missing', 'الملف مش موجود');
      id = up.done.id;
    }
    var f = ownFile_(id), t = f.appProperties, kind = KINDS[ext_(f.name)];
    if (!a.uploadId) open_(s, t.i);
    var out = convert_(f, kind);
    return ITEMS[t.i][3] && !s.admin ? { size: out.size } : out;
  },

  /** One piece of a file's bytes, base64. */
  read: function (a, s) {
    var f = ownFile_(a.id), size = Number(f.size) || 0;
    open_(s, f.appProperties.i);
    var off = Math.max(0, Math.round(Number(a.offset)) || 0);
    var len = Math.max(1, Math.min(MAX_READ, Math.round(Number(a.length)) || MAX_READ));
    if (off >= size) return { data: '', size: size };
    var end = Math.min(size, off + len) - 1;
    var res = UrlFetchApp.fetch(API_FILES + '/' + f.id + '?alt=media', { headers: merge_(bearer_(), { Range: 'bytes=' + off + '-' + end }), muteHttpExceptions: true });
    var status = res.getResponseCode();
    if (status !== 206 && status !== 200) fail_('server', 'تعذّرت قراءة الملف من Drive (' + status + ')');
    var bytes = res.getContent();
    if (status === 200 && bytes.length > end - off + 1) bytes = bytes.slice(off, end + 1);
    return { data: Utilities.base64Encode(bytes), size: size };
  },

  /** Moves a file and its PDF copy to the Drive trash (recoverable for 30 days). */
  remove: function (a, s) {
    var f = ownFile_(a.id);
    if (f.appProperties.cf !== '1') fail_('missing', 'الملف مش موجود');
    open_(s, f.appProperties.i);
    trash_([f.id].concat(copiesOf_(f.id).map(function (x) { return x.id; })));
    changed_();
    return true;
  },

  /** Saves the order the files take in the page and in the exported PDF. */
  order: function (a, s) {
    var code = code_(a.code), year = year_(a.year), item = item_(a.item), slot = slot_(item, a.slot), have = {};
    open_(s, item);
    listFiles_(code, year).forEach(function (f) { if (f.item === item && f.slot === slot) have[f.id] = true; });
    var ids = (a.ids || []).slice(0, 200).filter(function (id) { return have[id]; });
    fetchAll_(ids.map(function (id, i) { return { url: API_FILES + '/' + id + '?fields=id', method: 'patch', body: { appProperties: { o: String(i + 1) } } }; }));
    return true;
  },

  /** Brings an item's files over from another academic year of the same course. */
  copyItem: function (a, s) {
    var code = code_(a.code), from = year_(a.from), to = year_(a.to), item = item_(a.item);
    open_(s, item);
    if (from === to) fail_('input', 'اختار سنة تانية');
    var there = {}, src = [];
    listFiles_(code, to).forEach(function (f) { if (f.item === item) there[f.slot + '/' + f.name] = true; });
    // Graded student samples belong to their own year's students, so they never carry over.
    src = listFiles_(code, from).filter(function (f) { return f.item === item && f.slot !== 'samples' && !there[f.slot + '/' + f.name]; }).slice(0, 60);
    if (!src.length) return [];
    var tag = function (f, more) { return merge_({ c: code, y: to, i: item, s: f.slot }, more); };
    var made = fetchAll_(src.map(function (f) {
      var props = tag(f, { cf: '1', n: s.name });
      if (f.o) props.o = String(f.o);
      return { url: API_FILES + '/' + f.id + '/copy?fields=' + encodeURIComponent(FILE_FIELDS), method: 'post', body: { name: f.name, parents: [itemFolder_(code, to, item, f.slot)], appProperties: props } };
    }));
    var withPdf = [];
    src.forEach(function (f, i) { if (made[i] && f.pdf && f.pdf.id !== f.id) withPdf.push([f, made[i]]); });
    var pdfs = fetchAll_(withPdf.map(function (p) {
      return { url: API_FILES + '/' + p[0].pdf.id + '/copy?fields=id,size', method: 'post', body: { name: p[0].name.replace(/\.[^.]+$/, '') + '.pdf', parents: [copiesFolder_()], appProperties: tag(p[0], { cfp: '1', of: p[1].id }) } };
    }));
    var idx = {};
    withPdf.forEach(function (p, i) { if (pdfs[i]) idx[p[1].id] = { id: pdfs[i].id, size: Number(pdfs[i].size) }; });
    changed_();
    return made.filter(Boolean).map(function (f) { return hide_(info_(f, idx), s); });
  },

  /** For one course, or (admin) for every course at once. */
  addYear: function (a, s) {
    if (a.all) admin_(s);
    var year = year_(a.year), code = a.all ? '' : code_(a.code);
    withLock_(function () {
      var key = code ? 'Y_' + code : 'Y_ALL', p = props_(), list = (p.getProperty(key) || '').split(',').filter(Boolean);
      if (list.indexOf(year) < 0) { list.push(year); p.setProperty(key, list.sort().join(',')); }
    });
    if (code) yearFolder_(code, year);
    return true;
  },

  /** Only an empty year can be removed. */
  removeYear: function (a, s) {
    admin_(s);
    var year = year_(a.year), code = code_(a.code);
    if (year === BASE_YEAR) fail_('input', 'السنة دي أساسية ومش بتتمسح');
    if (listFiles_(code, year).length) fail_('input', 'السنة فيها ملفات — امسح الملفات الأول');
    withLock_(function () {
      var p = props_(), mine = (p.getProperty('Y_' + code) || '').split(',').filter(Boolean), all = (p.getProperty('Y_ALL') || '').split(',').filter(Boolean);
      if (all.indexOf(year) >= 0) fail_('input', 'السنة دي متضافة لكل المواد، فمش بتتشال من مادة لوحدها');
      p.setProperty('Y_' + code, mine.filter(function (y) { return y !== year; }).join(','));
      p.deleteProperty('NA_' + code + '_' + year);
    });
    return true;
  },

  /** Marks an item as not applicable (e.g. no practical exam), so it isn't counted as missing. */
  setNa: function (a, s) {
    var code = code_(a.code), year = year_(a.year), item = item_(a.item), key = 'NA_' + code + '_' + year;
    open_(s, item);
    return withLock_(function () {
      var p = props_(), list = (p.getProperty(key) || '').split(',').filter(function (x) { return x && x !== item; });
      if (a.on) list.push(item);
      if (list.length) p.setProperty(key, list.join(',')); else p.deleteProperty(key);
      return list;
    });
  },

  setTerm: function (a, s) {
    admin_(s);
    var term = Number(a.term);
    if (term !== 1 && term !== 2) fail_('input', 'ترم غير صالح');
    props_().setProperty('T_' + code_(a.code), String(term));
    return true;
  },

  /** Changing the codes signs everyone out; the caller gets a fresh session. */
  setCodes: function (a, s) {
    admin_(s);
    return withLock_(function () { saveCodes_(a.staff, a.admin); return newSession_('admin', s.name); });
  }
};

/* ===================== Files ===================== */
function counts_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('counts');
  if (hit) return JSON.parse(hit);
  var out = {};
  query_("appProperties has { key='cf' and value='1' }", 'appProperties').forEach(function (f) {
    var t = f.appProperties;
    if (!catalogItem_(t.c) || !ITEMS[t.i]) return;
    var y = (out[t.c] = out[t.c] || {}), i = (y[t.y] = y[t.y] || {}), n = (i[t.i] = i[t.i] || {});
    n[t.s] = (n[t.s] || 0) + 1;
  });
  // Drive search can lag a few seconds behind an upload, so right after a change the answer is kept only briefly.
  try { cache.put('counts', JSON.stringify(out), cache.get('fresh') ? 10 : 300); } catch (e) {}
  return out;
}

function changed_() { var c = CacheService.getScriptCache(); c.remove('counts'); c.put('fresh', '1', 60); }

function tagQuery_(tags) {
  return Object.keys(tags).map(function (k) { return "appProperties has { key='" + k + "' and value='" + tags[k] + "' }"; }).join(' and ');
}

/** All live files that match a Drive query (handles paging). */
function query_(q, fields) {
  var out = [], page = '';
  do {
    var r = drive_('get', '?pageSize=1000&spaces=drive&q=' + encodeURIComponent(q + ' and trashed=false') +
      '&fields=' + encodeURIComponent('nextPageToken,files(' + fields + ')') + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
    out = out.concat(r.files || []);
    page = r.nextPageToken || '';
  } while (page);
  return out;
}

function listFiles_(code, year) {
  var idx = {};
  query_(tagQuery_({ cfp: '1', c: code, y: year }), 'id,size,appProperties').forEach(function (f) { idx[f.appProperties.of] = { id: f.id, size: Number(f.size) }; });
  return query_(tagQuery_({ cf: '1', c: code, y: year }), FILE_FIELDS)
    .filter(function (f) { return ITEMS[f.appProperties.i] && KINDS[ext_(f.name)]; })
    .map(function (f) { return info_(f, idx); });
}

function info_(f, idx) {
  var t = f.appProperties || {}, ext = ext_(f.name), size = Number(f.size) || 0;
  return {
    id: f.id, name: f.name, ext: ext, size: size, at: Date.parse(f.createdTime) || Date.now(), by: t.n || '',
    item: t.i, slot: t.s, o: Number(t.o) || 0, pdf: ext === 'pdf' ? { id: f.id, size: size } : (idx[f.id] || null)
  };
}

function hide_(f, s) {
  if (s.admin || !ITEMS[f.item][3]) return f;
  return { locked: true, name: f.name, ext: f.ext, size: f.size, at: f.at, by: f.by, item: f.item, slot: f.slot, o: f.o };
}

function copiesOf_(id) { return query_(tagQuery_({ cfp: '1', of: id }), 'id,size'); }

function replaceOlder_(up, keepId) {
  var old = query_(tagQuery_({ cf: '1', c: up.code, y: up.year, i: up.item, s: up.slot }), 'id,name')
    .filter(function (f) { return f.name === up.name && f.id !== keepId; }), ids = [];
  old.forEach(function (f) { ids.push(f.id); copiesOf_(f.id).forEach(function (x) { ids.push(x.id); }); });
  trash_(ids);
}

function trash_(ids) {
  fetchAll_(ids.map(function (id) { return { url: API_FILES + '/' + id + '?fields=id', method: 'patch', body: { trashed: true } }; }));
}

/** A file is only reachable when this tool created it: Drive shows appProperties to the app that wrote them, and nobody else's files have them. */
function ownFile_(id) {
  id = str_(id, 80);
  if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) fail_('input', 'ملف غير معروف');
  var res = UrlFetchApp.fetch(API_FILES + '/' + id + '?fields=' + encodeURIComponent(FILE_FIELDS + ',trashed'), { headers: bearer_(), muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) fail_('missing', 'الملف مش موجود');
  var f = JSON.parse(res.getContentText()), t = f.appProperties || {};
  if (f.trashed || !(t.cf === '1' || t.cfp === '1') || !ITEMS[t.i]) fail_('missing', 'الملف مش موجود');
  return f;
}

function convert_(f, kind) {
  if (kind === 'pdf') return { id: f.id, size: Number(f.size) };
  var have = copiesOf_(f.id)[0], t = f.appProperties;
  if (have) return { id: have.id, size: Number(have.size) };
  var copy = UrlFetchApp.fetch(API_FILES + '/' + f.id + '/copy?fields=id', {
    method: 'post', contentType: 'application/json; charset=UTF-8', headers: bearer_(), muteHttpExceptions: true,
    // cf and cfp are blanked so the temporary Google file never shows up as one of the course's files
    payload: JSON.stringify({ name: 'converting - ' + f.name, mimeType: GOOGLE_TYPE[kind], parents: [copiesFolder_()], appProperties: { cf: '0', cfp: '0' } })
  });
  if (copy.getResponseCode() !== 200) fail_('convert', 'Google مقدرش يحوّل الملف ده — احفظه PDF من جهازك وارفعه');
  var gid = JSON.parse(copy.getContentText()).id;
  try {
    var bytes = exportPdf_(gid, kind), name = f.name.replace(/\.[^.]+$/, '') + '.pdf';
    var meta = { name: name, parents: [copiesFolder_()], mimeType: 'application/pdf', appProperties: { cfp: '1', of: f.id, c: t.c, y: t.y, i: t.i, s: t.s } };
    var start = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size', {
      method: 'post', contentType: 'application/json; charset=UTF-8', headers: bearer_(), payload: JSON.stringify(meta), muteHttpExceptions: true
    });
    var up = UrlFetchApp.fetch(header_(start, 'Location'), { method: 'put', contentType: 'application/pdf', payload: bytes, muteHttpExceptions: true });
    if (up.getResponseCode() !== 200 && up.getResponseCode() !== 201) fail_('server', 'تعذّر حفظ نسخة الـ PDF (' + up.getResponseCode() + ')');
    var saved = JSON.parse(up.getContentText());
    return { id: saved.id, size: Number(saved.size) || bytes.length };
  } finally {
    UrlFetchApp.fetch(API_FILES + '/' + gid, { method: 'delete', headers: bearer_(), muteHttpExceptions: true });
  }
}

function exportPdf_(gid, kind) {
  var links = [];
  try { links.push(drive_('get', '/' + gid + '?fields=exportLinks').exportLinks['application/pdf']); } catch (e) {}
  links.push('https://docs.google.com/' + (kind === 'slides' ? 'presentation' : 'document') + '/d/' + gid + '/export?format=pdf');
  links.push(API_FILES + '/' + gid + '/export?mimeType=application%2Fpdf');
  for (var i = 0; i < links.length; i++) {
    if (!links[i]) continue;
    try {
      var res = UrlFetchApp.fetch(links[i], { headers: bearer_(), muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        var b = res.getContent();
        if (b.length > 100 && b[0] === 37 && b[1] === 80 && b[2] === 68 && b[3] === 70) return b;   // %PDF
      }
    } catch (e) {}
  }
  fail_('convert', 'التحويل لـ PDF فشل (الملف ممكن يكون كبير) — احفظه PDF من جهازك وارفعه');
}

/* ===================== Folders ===================== */
function liveFolder_(id) {
  if (!id) return false;
  var res = UrlFetchApp.fetch(API_FILES + '/' + id + '?fields=trashed', { headers: bearer_(), muteHttpExceptions: true });
  return res.getResponseCode() === 200 && !JSON.parse(res.getContentText()).trashed;
}

function newFolder_(name, parent) {
  return drive_('post', '?fields=id', { name: name.replace(/[\\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim(), mimeType: FOLDER, parents: parent ? [parent] : undefined }).id;
}

/** The folder id kept under a script property; made again if someone deleted it from Drive. */
function keptFolder_(key, name, parentFn) {
  var p = props_(), id = p.getProperty(key);
  if (liveFolder_(id)) return id;
  var parent = parentFn ? parentFn() : null;
  return withLock_(function () {
    var now = p.getProperty(key);
    if (now !== id && liveFolder_(now)) return now;
    now = newFolder_(name, parent);
    p.setProperty(key, now);
    return now;
  });
}

function rootFolder_() { return keptFolder_('ROOT_ID', ROOT_NAME, null); }
function copiesFolder_() { return keptFolder_('COPIES_ID', 'PDF copies', rootFolder_); }
function courseFolder_(code) { return keptFolder_('D_' + code, code + ' - ' + catalogItem_(code)[1], rootFolder_); }
function yearFolder_(code, year) { return keptFolder_('D_' + code + '_' + year, year, function () { return courseFolder_(code); }); }

function itemFolder_(code, year, item, slot) {
  var key = 'I_' + code + '_' + year, p = props_(), many = ITEMS[item][2].length > 1 && SLOT_FOLDER[slot];
  var make = function (name, title, parentFn) {
    var map = JSON.parse(p.getProperty(key) || '{}');
    if (liveFolder_(map[name])) return map[name];
    var parent = parentFn(), was = map[name];
    return withLock_(function () {
      map = JSON.parse(p.getProperty(key) || '{}');
      if (map[name] !== was && liveFolder_(map[name])) return map[name];
      map[name] = newFolder_(title, parent);
      p.setProperty(key, JSON.stringify(map));
      return map[name];
    });
  };
  var top = function () { return make(item, ('0' + ITEMS[item][0]).slice(-2) + ' - ' + ITEMS[item][1], function () { return yearFolder_(code, year); }); };
  return many ? make(item + '.' + slot, SLOT_FOLDER[slot], top) : top();
}

/* ===================== Small utilities ===================== */
function props_() { return PropertiesService.getScriptProperties(); }

function yearsOf_(code, all) {
  var list = [BASE_YEAR].concat((all.Y_ALL || '').split(','), (all['Y_' + code] || '').split(',')).filter(Boolean);
  return list.filter(function (y, i) { return list.indexOf(y) === i; }).sort();
}

function catalogItem_(code) { for (var i = 0; i < CATALOG.length; i++) if (CATALOG[i][0] === code) return CATALOG[i]; return null; }

function code_(v) {
  var code = str_(v, 20).toUpperCase();
  if (!catalogItem_(code)) fail_('input', 'اختار المادة من القائمة');
  return code;
}

function year_(v) {
  var m = /^(20\d\d)-(20\d\d)$/.exec(str_(v, 9));
  if (!m || Number(m[2]) !== Number(m[1]) + 1) fail_('input', 'سنة دراسية غير صالحة');
  return m[0];
}

function item_(v) { v = str_(v, 20); if (!ITEMS.hasOwnProperty(v)) fail_('input', 'بند غير معروف'); return v; }
function slot_(item, v) { v = str_(v, 20) || 'main'; if (ITEMS[item][2].indexOf(v) < 0) fail_('input', 'مكان غير معروف'); return v; }

/** Uploader's name: letters of any language, digits and simple punctuation; Drive allows 124 bytes for a tag. */
function name_(v) {
  var n = str_(v, 40).replace(/[<>"'\\\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (n.length < 2) fail_('input', 'اكتب اسمك');
  return n;
}

function ext_(name) { var m = /\.([A-Za-z0-9]+)$/.exec(String(name)); return m ? m[1].toLowerCase() : ''; }

function fileName_(v) {
  var name = str_(v, 200).replace(/[\\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!KINDS.hasOwnProperty(ext_(name)) || name.replace(/\.[^.]+$/, '') === '') fail_('input', 'المسموح: Word و PDF و PowerPoint بس');
  return name;
}

/** Drive REST call that must succeed. */
function drive_(method, path, body) {
  var opt = { method: method, headers: bearer_(), muteHttpExceptions: true };
  if (body) { opt.contentType = 'application/json; charset=UTF-8'; opt.payload = JSON.stringify(body); }
  var res = UrlFetchApp.fetch(API_FILES + path, opt), code = res.getResponseCode();
  if (code !== 200 && code !== 201) { console.error('Drive ' + code + ' ' + method + ' ' + path + ' ' + res.getContentText().slice(0, 500)); fail_('server', 'Drive مردش كويس (' + code + ') — جرّب تاني'); }
  return JSON.parse(res.getContentText());
}

/** Several Drive REST calls side by side, ten at a time; a failed one gives null. */
function fetchAll_(calls) {
  var out = [];
  for (var i = 0; i < calls.length; i += 10) {
    UrlFetchApp.fetchAll(calls.slice(i, i + 10).map(function (c) {
      return { url: c.url, method: c.method, contentType: 'application/json; charset=UTF-8', headers: bearer_(), payload: JSON.stringify(c.body), muteHttpExceptions: true };
    })).forEach(function (r) { out.push(r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : null); });
  }
  return out;
}

function bearer_() { return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }; }

function merge_(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }

function header_(res, name) {
  var h = res.getHeaders(), low = name.toLowerCase();
  for (var k in h) if (String(k).toLowerCase() === low) return String(h[k]);
  return '';
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) fail_('busy', 'الخادم مشغول، جرّب كمان ثواني');
  try { return fn(); } finally { lock.releaseLock(); }
}

/** Compares without leaking where the first difference is. */
function same_(a, b) {
  a = String(a); b = String(b);
  var d = a.length ^ b.length;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

function fail_(code, msg) { var e = new Error(msg); e.qb = true; e.code = code; throw e; }

function str_(v, max) { return String(v == null ? '' : v).trim().slice(0, max || 500); }

function hex_(n) {
  var s = '';
  while (s.length < n) s += Utilities.getUuid().replace(/-/g, '');
  return s.slice(0, n).toLowerCase();
}
