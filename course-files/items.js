// The course file's items, in the department template's order (its item 17, "Evidence of Implementing
// Improvement Actions from the Previous Semester", was dropped, so Final Result moved from 18 to 17).
// Keys and slots must match ITEMS in backend/Code.gs.
export const SECTIONS = {
  edu: { ar: 'العملية التعليمية', en: 'Teaching' },
  quality: { ar: 'الجودة', en: 'Quality' },
  control: { ar: 'الكنترول', en: 'Control office' }
};

const main = (label = 'الملفات') => ({ key: 'main', label, en: 'Files' });
const samples = { key: 'samples', label: 'نماذج مقيّمة للطلبة', en: 'Evaluated Samples', hint: 'ورق حقيقي لطلبة بعد التصحيح. ينفع كمان تصوّره بالموبايل، والصور اللي تختارها مع بعض بتبقى ملف PDF واحد.', photos: true };
const exam = { key: 'exam', label: 'الامتحان', en: 'Exam' };
const answer = { key: 'answer', label: 'نموذج الإجابة', en: 'Model Answer' };

export const ITEMS = [
  { no: 1, key: 'spec', section: 'quality', title: 'Approved Course Specification & Course Matrices', ar: 'توصيف المقرر المعتمد والمصفوفات', slots: [main()] },
  { no: 2, key: 'cv', section: 'quality', title: 'CV(s) of the Course Instructor(s)', ar: 'السيرة الذاتية للقائمين على التدريس', slots: [main()] },
  { no: 3, key: 'timetable', section: 'edu', title: 'Course Timetable', ar: 'جدول المقرر', slots: [main()] },
  { no: 4, key: 'students', section: 'edu', title: 'List of Students Enrolled in the Course', ar: 'قائمة الطلاب المسجلين', slots: [main()] },
  { no: 5, key: 'attendance', section: 'edu', title: 'Attendance Sheets for Lectures and Practical Sessions', ar: 'كشوف حضور المحاضرات والعملي', slots: [main()] },
  { no: 6, key: 'schedule', section: 'edu', title: 'Timeline for Teaching the Course Topics (Course Schedule)', ar: 'الخطة الزمنية لموضوعات المقرر', slots: [main()] },
  { no: 7, key: 'material', section: 'edu', title: 'Course Material and Lectures', ar: 'المحاضرات والمادة العلمية', slots: [main('المحاضرات')] },
  { no: 8, key: 'activities', section: 'edu', title: 'Samples of Learning and Teaching Activities and Student Assignments', ar: 'الأنشطة والتكليفات', slots: [main('الأنشطة والتكليفات'), samples] },
  { no: 9, key: 'quizzes', section: 'edu', title: 'Class Work Exams (Quizzes)', ar: 'الكويزات', slots: [main('الكويزات بنموذج الإجابة'), samples] },
  { no: 10, key: 'midterm', section: 'edu', title: 'Midterm Exam with Model Answer', ar: 'امتحان الميدتيرم', slots: [exam, answer, samples] },
  { no: 11, key: 'practical', section: 'edu', title: 'Practical Exam with Model Answer', ar: 'الامتحان العملي', slots: [exam, answer, samples] },
  { no: 12, key: 'final', section: 'control', title: 'Final Exam with Model Answer', ar: 'الامتحان النهائي', slots: [exam, answer] },
  { no: 13, key: 'blueprint', section: 'control', title: 'Exam Blueprint', ar: 'مواصفات الورقة الامتحانية', slots: [main()] },
  { no: 14, key: 'classwork', section: 'control', title: 'Class Work Mark List', ar: 'كشف درجات أعمال السنة', slots: [main()] },
  { no: 15, key: 'evaluation', section: 'quality', title: 'Student Course Evaluation', ar: 'تقييم الطلاب للمقرر', slots: [main()] },
  { no: 16, key: 'reports', section: 'quality', title: 'Course Reports', ar: 'تقارير المقرر', slots: [main()] },
  { no: 17, key: 'results', section: 'control', title: 'Final Result and Course Statistics', ar: 'النتيجة النهائية وإحصائيات المقرر', slots: [main()] }
];

export const itemByKey = k => ITEMS.find(i => i.key === k);

/** 'na' | 'done' | 'part' | 'none' from an item's file counts per slot. */
export function itemState(item, counts, na) {
  if (na) return 'na';
  const n = item.slots.filter(s => counts && counts[s.key]).length;
  return n === item.slots.length ? 'done' : n ? 'part' : 'none';
}
