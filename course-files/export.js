// Builds one course file PDF: cover, table of contents, a divider before every item, then the item's files.
// Dividers follow the department's Word template (A4 landscape, navy / gold rules, light-blue title box with a maroon border).
// Pure function over bytes: the page passes `getBytes(file)`; nothing here talks to the server.

const A4 = [841.89, 595.28];
const FOOT = 'Faculty of Applied Health Science Technology - Delta University for Science and Technology';
const SAMPLES = "Evaluated Samples of Students' Work";
// "ملف المقرر" as an outline (the built-in PDF fonts have no Arabic); 1000 units per em, 4430 wide
const AR_TITLE = 'M-60 90H-20Q71 90 114 53Q156 16 155 -70Q155 -93 152 -118Q149 -144 144 -173L123 -306L232 -323L247 -230Q255 -182 260 -142Q264 -101 264 -75Q264 -3 246 55Q228 113 192 154Q156 196 103 218Q50 240 -19 240H-60ZM279 90H319Q410 90 452 53Q495 16 494 -70Q494 -93 491 -118Q488 -144 483 -173L462 -306L571 -323L586 -230Q590 -208 592 -188Q595 -168 597 -150H689V-30L659 0H597Q580 111 510 176Q439 240 320 240H279ZM659 -120 689 -150H796L798 -155Q760 -193 746 -236Q731 -278 731 -318Q731 -363 745 -402Q759 -442 785 -472Q811 -501 848 -518Q884 -535 928 -535Q972 -535 1008 -518Q1045 -501 1071 -472Q1097 -442 1111 -402Q1125 -363 1125 -318Q1125 -278 1110 -236Q1096 -193 1058 -155L1060 -150H1171V-30L1141 0H1131Q1077 0 1026 -14Q975 -28 929 -64Q883 -28 832 -14Q781 0 727 0H659ZM928 -163Q979 -192 1005 -224Q1031 -255 1031 -295Q1031 -337 1003 -361Q975 -385 934 -385H922Q881 -385 853 -361Q825 -337 825 -295Q825 -255 851 -224Q877 -192 928 -163ZM997 -615Q971 -615 954 -631Q938 -647 938 -682Q938 -717 954 -733Q971 -749 997 -749H1017Q1043 -749 1060 -733Q1076 -717 1076 -682Q1076 -647 1060 -631Q1043 -615 1017 -615ZM839 -615Q813 -615 796 -631Q780 -647 780 -682Q780 -717 796 -733Q813 -749 839 -749H859Q885 -749 902 -733Q918 -717 918 -682Q918 -647 902 -631Q885 -615 859 -615ZM1141 -120 1171 -150H1258Q1257 -156 1257 -162Q1257 -168 1257 -174Q1257 -295 1397 -376L1461 -413H1593L1672 -201Q1683 -170 1700 -160Q1716 -150 1749 -150H1779V-30L1749 0Q1683 0 1645 -20Q1607 -41 1582 -85L1576 -84V0H1449Q1376 0 1332 -30Q1288 -59 1270 -104H1261Q1233 0 1141 0ZM1348 -188Q1348 -166 1365 -158Q1382 -150 1406 -150H1553L1503 -282L1412 -246Q1380 -233 1364 -220Q1348 -206 1348 -188ZM1749 -120 1779 -150H1823Q1861 -150 1874 -164Q1886 -179 1886 -210V-740H2006V-210Q2006 -103 1964 -52Q1923 -1 1823 0H1749ZM2126 -740H2246V0H2126ZM2973 12Q2864 12 2790 0Q2715 -12 2669 -40Q2623 -67 2602 -111Q2582 -155 2582 -220Q2582 -260 2592 -308Q2603 -356 2622 -403L2718 -375Q2701 -341 2692 -310Q2682 -278 2682 -253Q2682 -224 2694 -204Q2706 -185 2733 -173Q2760 -161 2804 -156Q2848 -150 2913 -150H3211L3213 -155Q3175 -193 3160 -236Q3146 -278 3146 -318Q3146 -363 3160 -402Q3174 -442 3200 -472Q3226 -501 3262 -518Q3299 -535 3343 -535Q3387 -535 3424 -518Q3460 -501 3486 -472Q3512 -442 3526 -402Q3540 -363 3540 -318Q3540 -278 3526 -236Q3511 -193 3473 -155L3475 -150H3586V-30L3556 0H3546Q3492 0 3441 -14Q3390 -28 3344 -64Q3298 -28 3206 -8Q3113 12 2973 12ZM3343 -163Q3394 -192 3420 -224Q3446 -255 3446 -295Q3446 -337 3418 -361Q3390 -385 3349 -385H3337Q3296 -385 3268 -361Q3240 -337 3240 -295Q3240 -255 3266 -224Q3292 -192 3343 -163ZM3334 -617Q3308 -617 3292 -633Q3275 -649 3275 -684Q3275 -719 3292 -735Q3308 -751 3334 -751H3354Q3380 -751 3396 -735Q3413 -719 3413 -684Q3413 -649 3396 -633Q3380 -617 3354 -617ZM3556 -120 3586 -150H3611Q3691 -150 3691 -220V-740H3811V-220Q3811 -150 3881 -150H3916V-30L3886 0Q3804 0 3761 -32Q3718 -65 3704 -135H3698Q3685 -65 3652 -32Q3619 0 3556 0ZM4033 -56Q4010 -25 3976 -12Q3941 0 3886 0V-120L3916 -150Q3953 -150 3970 -161Q3987 -172 3998 -200L4026 -269Q4039 -301 4055 -329Q4071 -357 4093 -378Q4115 -399 4142 -411Q4170 -423 4206 -423Q4300 -423 4348 -349Q4395 -275 4395 -144V-115L4300 26ZM4088 -195 4289 -134V-144Q4289 -204 4260 -238Q4231 -272 4181 -272Q4149 -272 4126 -255Q4102 -238 4090 -201Z';

let libP = null;
export function loadPdfLib() {
  if (window.PDFLib) return Promise.resolve(window.PDFLib);
  libP = libP || new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/pdf-lib.min.js', import.meta.url).href;
    s.onload = () => ok(window.PDFLib);
    s.onerror = () => { libP = null; no({ error: 'net', message: 'تعذّر تحميل أداة الـ PDF — جرّب تاني' }); };
    document.head.append(s);
  });
  return libP;
}

/** Characters the built-in fonts can't draw would stop the export, so they are dropped. */
const plain = s => String(s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[^\x20-\x7e\u00a0-\u00ff\u2013\u2014]/g, '');

function wrap(text, font, size, width) {
  const lines = []; let line = '';
  for (const w of plain(text).split(' ')) {
    const t = line ? line + ' ' + w : w;
    if (line && font.widthOfTextAtSize(t, size) > width) { lines.push(line); line = w; } else line = t;
  }
  return lines.concat(line || []);
}

/**
 * spec = { code, title, level, semester, items: [{ no, title, na, locked, slots: [{ key, files: [{ name, pdfBytesOf }] }] }],
 *          print: bool, perSheet: 1|2|4|6, logo: Uint8Array }
 * getBytes(file) -> Uint8Array of the file's PDF version. onStep({ done, total, name }).
 * Returns { bytes, pages, problems: [{ item, name, why }] }.
 */
export async function buildCourseFile(spec, getBytes, onStep = () => {}) {
  const { PDFDocument, StandardFonts, rgb, PDFName, PDFHexString } = await loadPdfLib();
  const hex = h => rgb(...[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
  const NAVY = hex('#1F4E79'), GOLD = hex('#C6922E'), MAROON = hex('#7F1D1D'), GREY = hex('#555555'), INK = hex('#222222'), LINE = hex('#C9D6E3'), PALE = hex('#EEF6FB');

  const doc = await PDFDocument.create();
  doc.setTitle(plain(`${spec.code} ${spec.title} - Course File ${spec.semester}`));
  doc.setAuthor('Emergency & Critical Care Technology Department - Delta University for Science and Technology');
  const sans = await doc.embedFont(StandardFonts.HelveticaBold), sansR = await doc.embedFont(StandardFonts.Helvetica);
  const serif = await doc.embedFont(StandardFonts.TimesRomanBold), serifR = await doc.embedFont(StandardFonts.TimesRoman);
  const logo = await doc.embedPng(spec.logo);

  const X = 72, W = 697.9, H = A4[1];
  const center = (p, t, font, size, y, color) => p.drawText(t, { x: (A4[0] - font.widthOfTextAtSize(t, size)) / 2, y, size, font, color });
  /** Logo and rules shared by the cover, the contents page and the dividers; `top` and `foot` are distances from the page top. */
  const frame = (top, foot, footFont) => {
    const p = doc.addPage(A4);
    p.drawImage(logo, { x: (A4[0] - 249) / 2, y: H - top - 57, width: 249, height: 57 });
    p.drawRectangle({ x: X, y: H - top - 69, width: W, height: 5.5, color: NAVY });
    p.drawRectangle({ x: X, y: H - foot, width: W, height: 5.5, color: GOLD });
    center(p, FOOT, footFont, 10, H - foot - 21, GREY);
    return p;
  };

  const blank = () => doc.addPage(A4);
  /** Double-sided printing: whatever comes next starts on a new sheet. */
  const newSheet = () => { if (spec.print && doc.getPageCount() % 2) blank(); };

  /* cover */
  const cover = frame(100, 470, sansR);
  cover.drawSvgPath(AR_TITLE, { x: (A4[0] - 4430 * .022) / 2, y: H - 206, scale: .022, color: hex('#3E6C99'), borderWidth: 0 });
  center(cover, 'COURSE FILE', sans, 28, H - 246, NAVY);
  cover.drawRectangle({ x: (A4[0] - 65) / 2, y: H - 272, width: 65, height: 1.8, color: GOLD });
  const rows = [['Course Code:', spec.code], ['Course Title:', spec.title], ['Level:', spec.level], ['Semester:', spec.semester]];
  rows.forEach(([k, v], i) => {
    const y = H - 300 - 32 * (i + 1), x = 131, w1 = 130, w2 = 450;
    cover.drawRectangle({ x, y, width: w1, height: 32, color: hex('#F7FAFC'), borderColor: LINE, borderWidth: .75 });
    cover.drawRectangle({ x: x + w1, y, width: w2, height: 32, borderColor: LINE, borderWidth: .75 });
    cover.drawText(k, { x: x + 10, y: y + 11, size: 14, font: sans, color: NAVY });
    let size = 14; while (size > 9 && sans.widthOfTextAtSize(plain(v), size) > w2 - 20) size -= .5;
    cover.drawText(plain(v), { x: x + w1 + 10, y: y + 11, size, font: sans, color: INK });
  });
  newSheet();

  /* contents page: placed now, filled once the page numbers are known */
  const toc = frame(72, 520, sansR);

  const divider = (title, sub) => {
    newSheet();
    const p = frame(135, 440, serifR), bx = X, by = H - 355, bh = 110;
    p.drawRectangle({ x: bx, y: by, width: W, height: bh, color: PALE, borderColor: MAROON, borderWidth: 1.5 });
    const lines = wrap(title, serif, 18, W - 60), lh = 24, all = lines.length * lh + (sub ? 24 : 0);
    let y = by + bh / 2 + all / 2 - 18;
    for (const l of lines) { center(p, l, serif, 18, y, NAVY); y -= lh; }
    if (sub) center(p, sub, serif, 15, y - 2, MAROON);
    return doc.getPageCount();
  };

  const problems = [], outline = [], total = spec.items.reduce((n, i) => n + (i.locked || i.na ? 0 : i.slots.reduce((m, s) => m + s.files.length, 0)), 0);
  let done = 0;

  const addPages = async (src, perSheet) => {
    const pages = src.getPages();
    const slides = perSheet > 1 && pages.length > 1 && pages.every(p => p.getWidth() > p.getHeight() && p.getRotation().angle % 360 === 0);
    if (slides) {
      try {
        const [cols, rowsN] = { 2: [1, 2], 4: [2, 2], 6: [2, 3] }[perSheet], size = perSheet === 4 ? A4 : [A4[1], A4[0]];
        const emb = await doc.embedPages(pages), m = 26, gap = 14;
        const cw = (size[0] - 2 * m - gap * (cols - 1)) / cols, ch = (size[1] - 2 * m - gap * (rowsN - 1)) / rowsN;
        for (let i = 0; i < emb.length; i += perSheet) {
          const p = doc.addPage(size);
          emb.slice(i, i + perSheet).forEach((e, j) => {
            const k = Math.min(cw / e.width, ch / e.height), w = e.width * k, h = e.height * k;
            const x = m + (j % cols) * (cw + gap) + (cw - w) / 2, y = size[1] - m - Math.floor(j / cols) * (ch + gap) - ch + (ch - h) / 2;
            p.drawPage(e, { x, y, width: w, height: h });
            p.drawRectangle({ x, y, width: w, height: h, borderColor: LINE, borderWidth: .75 });
          });
        }
        return;
      } catch (e) { /* a slide with no content can't be embedded: copy the pages one by one instead */ }
    }
    (await doc.copyPages(src, src.getPageIndices())).forEach(p => doc.addPage(p));
  };

  for (const item of spec.items) {
    if (item.locked || item.na) { outline.push({ item, page: 0 }); continue; }
    const entry = { item, page: divider(item.title), kids: [] };
    outline.push(entry);
    for (const slot of item.slots) {
      if (!slot.files.length) continue;
      if (slot.key === 'samples') entry.kids.push({ title: SAMPLES, page: divider(item.title, SAMPLES) });
      for (const f of slot.files) {
        onStep({ done, total, name: f.name });
        let src = null, why = '';
        try {
          src = await PDFDocument.load(await getBytes(f), { updateMetadata: false });
        } catch (e) {
          why = /encrypt/i.test(e && e.message || '') ? 'الملف عليه حماية — اطبعه PDF من جديد وارفعه' : e && e.error ? e.message : 'الملف تالف أو مش PDF سليم';
        }
        if (src) {
          newSheet();
          const before = doc.getPageCount();
          try {
            await addPages(src, item.key === 'material' ? spec.perSheet : 1);
            entry.kids.push({ title: f.name.replace(/\.[^.]+$/, ''), page: before + 1 });
          } catch (e) {
            while (doc.getPageCount() > before) doc.removePage(doc.getPageCount() - 1);
            why = 'تعذّرت إضافة صفحات الملف';
          }
        }
        if (why) problems.push({ item: item.title, name: f.name, why });
        done++;
      }
    }
  }
  onStep({ done: total, total, name: '' });

  /* contents page */
  center(toc, 'Table of Contents of the Course File', sans, 17, H - 170, NAVY);
  toc.drawRectangle({ x: (A4[0] - 65) / 2, y: H - 184, width: 65, height: 1.8, color: GOLD });
  const links = [], colW = W / 2, half = Math.ceil(spec.items.length / 2), boxTop = H - 200, boxH = 288;
  toc.drawRectangle({ x: X, y: boxTop - boxH, width: colW, height: boxH, borderColor: hex('#E9C77B'), borderWidth: .75 });
  toc.drawRectangle({ x: X + colW, y: boxTop - boxH, width: colW, height: boxH, borderColor: hex('#E9C77B'), borderWidth: .75 });
  [outline.slice(0, half), outline.slice(half)].forEach((list, c) => {
    let y = boxTop - 21;
    for (const { item, page } of list) {
      const x = X + c * colW + 10, lines = wrap(item.title, sans, 11, colW - 86), top = y + 12;
      toc.drawText(item.no + '.', { x, y, size: 11, font: sans, color: NAVY });
      const mark = page ? String(page) : item.na ? 'N/A' : '-';
      toc.drawText(mark, { x: X + (c + 1) * colW - 12 - sans.widthOfTextAtSize(mark, 11), y: y - (lines.length - 1) * 14, size: 11, font: sans, color: page ? NAVY : GREY });
      for (const l of lines) { toc.drawText(l, { x: x + 24, y, size: 11, font: sans, color: page ? INK : GREY }); y -= 14; }
      if (page) links.push({ rect: [x, y + 8, X + (c + 1) * colW - 8, top], page });
      y -= 12.5;
    }
  });

  const ctx = doc.context, refs = doc.getPages().map(p => p.ref);
  toc.node.set(PDFName.of('Annots'), ctx.obj(links.map(l => ctx.register(ctx.obj({
    Type: 'Annot', Subtype: 'Link', Rect: l.rect, Border: [0, 0, 0], Dest: [refs[l.page - 1], 'Fit']
  })))));

  /* bookmarks */
  const root = ctx.nextRef();
  const build = (nodes, parent) => {
    const ids = nodes.map(() => ctx.nextRef());
    nodes.forEach((n, i) => {
      const o = { Title: PDFHexString.fromText(n.title), Parent: parent, Dest: [refs[n.page - 1], 'Fit'] };
      if (i) o.Prev = ids[i - 1];
      if (i < ids.length - 1) o.Next = ids[i + 1];
      if (n.kids && n.kids.length) { const k = build(n.kids, ids[i]); Object.assign(o, { First: k[0], Last: k[k.length - 1], Count: -k.length }); }
      ctx.assign(ids[i], ctx.obj(o));
    });
    return ids;
  };
  const top = build([{ title: 'Course File', page: 1 }, { title: 'Table of Contents', page: spec.print ? 3 : 2 }]
    .concat(outline.filter(o => o.page).map(o => ({ title: `${o.item.no}. ${o.item.title}`, page: o.page, kids: o.kids }))), root);
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: top[0], Last: top[top.length - 1], Count: top.length }));
  doc.catalog.set(PDFName.of('Outlines'), root);
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));

  const bytes = await doc.save();
  return { bytes, pages: doc.getPageCount(), problems };
}

/** Photos of students' papers -> one PDF, one photo per A4 page. */
export async function photosToPdf(files) {
  const { PDFDocument } = await loadPdfLib();
  const doc = await PDFDocument.create();
  for (const f of files) {
    let bmp;
    try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); }
    catch (e) { throw { error: 'file', message: 'الصورة "' + f.name + '" مش مقروءة' }; }
    const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    const jpg = await new Promise(r => c.toBlob(r, 'image/jpeg', .84));
    const img = await doc.embedJpg(await jpg.arrayBuffer());
    const size = c.width > c.height ? A4 : [A4[1], A4[0]], m = 14, s = Math.min((size[0] - 2 * m) / c.width, (size[1] - 2 * m) / c.height);
    doc.addPage(size).drawImage(img, { x: (size[0] - c.width * s) / 2, y: (size[1] - c.height * s) / 2, width: c.width * s, height: c.height * s });
  }
  return doc.save();
}
