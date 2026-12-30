/**
 * Lightweight i18n for Volta: English + Arabic with RTL support.
 *
 * - `LanguageProvider` stores the choice in localStorage and mirrors it onto
 *   <html lang> and <html dir> (RTL flips the whole layout for Arabic).
 * - Translations live in AR (below). English strings are the keys themselves,
 *   so `t("Save")` renders "Save" in English and the Arabic equivalent in ar.
 * - `t(key, vars)` substitutes {placeholders}.
 */
import { createContext, useContext } from "react";

export type Lang = "en" | "ar";

/** Arabic dictionary. Keys are the exact English strings used in the UI. */
export const AR: Record<string, string> = {
  // ── App shell / nav ──────────────────────────────────────────────────────
  Overview: "نظرة عامة",
  Cabinets: "الخزائن",
  Clients: "العملاء",
  Users: "المستخدمون",
  "Services": "كابلات ومفاتيح التلفاز",
  "Network Map": "خريطة الشبكة",
  Readings: "القراءات",
  "AI Meter Photos": "صور العدادات الذكية",
  "Collection returned to pending review": "أُعيد التحصيل إلى قائمة المراجعة",
  "Failed to change collection status": "تعذّر تغيير حالة التحصيل",
  "View collection details": "عرض تفاصيل التحصيل",
  "Change status": "تغيير الحالة",
  "Collection details": "تفاصيل التحصيل",
  "Review the recorded collection and its current status.": "راجع التحصيل المسجل وحالته الحالية.",
  "Last reviewed": "آخر مراجعة",
  "View {period} bill": "عرض فاتورة {period}",
  "Change approved collection status?": "هل تريد تغيير حالة التحصيل المعتمد؟",
  "This will remove {amount} from approved collections and recalculate the bill and client balance.": "سيؤدي ذلك إلى إزالة {amount} من التحصيلات المعتمدة وإعادة احتساب الفاتورة ورصيد العميل.",
  "Move to pending": "إعادة إلى قيد المراجعة",
  "Reject collection": "رفض التحصيل",
  "Drag this header to move the photo and compare it with the readings table.": "اسحب هذا الشريط لتحريك الصورة ومقارنتها بجدول القراءات.",
  Bills: "الفواتير",
  Collections: "التحصيلات",
  Expenses: "المصاريف",
  Tasks: "المهام",
  "AI Analyst": "المحلل الذكي",
  "Mobile app": "تطبيق الهاتف",
  "Android development build connected to the Volta development environment.":
    "نسخة تطوير أندرويد متصلة ببيئة تطوير فولتا.",
  "Android production build connected to the Volta production environment.":
    "نسخة أندرويد للإنتاج متصلة ببيئة فولتا الإنتاجية.",
  "Download Android app (dev)": "تنزيل تطبيق أندرويد (تطوير)",
  "Download Android app (production)": "تنزيل تطبيق أندرويد (الإنتاج)",
  "Leave empty for the official OpenAI API. Custom gateways are disabled for security.":
    "اتركه فارغًا لاستخدام واجهة OpenAI الرسمية. البوابات المخصصة معطلة لأسباب أمنية.",
  Settings: "الإعدادات",
  History: "السجل",
  "Utility Manager": "مدير المرافق",
  Workspace: "مساحة العمل",
  Infrastructure: "البنية التحتية",
  Operations: "العمليات",
  Insights: "التحليلات",
  Administration: "الإدارة",
  "Main menu": "القائمة الرئيسية",
  "Open navigation menu": "افتح قائمة التنقل",
  "Collapse menu": "طي القائمة",
  "Expand menu": "توسيع القائمة",
  "Volta home": "الصفحة الرئيسية لفولتا",
  "Signed in": "تم تسجيل الدخول",
  "Sign out": "تسجيل الخروج",
  Account: "الحساب",
  "Operating as tenant": "العمل ضمن المؤسسة",
  "Swipe horizontally to see all columns": "مرّر أفقيًا لعرض جميع الأعمدة",
  "Tenant mode": "وضع المؤسسة",
  Language: "اللغة",
  Notifications: "الإشعارات",
  "No role": "بدون دور",
  Unassigned: "غير مسند",
  "Full access": "وصول كامل",
  "Platform Admin": "مدير المنصة",
  "Tenant Admin": "مدير المؤسسة",
  "Change role": "تغيير الدور",
  "Change role for {name}": "تغيير دور {name}",
  "Change user role": "تغيير دور المستخدم",
  "Changes access for {name} immediately. The last tenant admin cannot be demoted.":
    "سيؤدي ذلك إلى تغيير صلاحيات {name} فورًا. لا يمكن تخفيض رتبة آخر مدير للمؤسسة.",
  "Role updated to {role}": "تم تحديث الدور إلى {role}",
  "Role unchanged": "لم يتغير الدور",
  "Failed to update user role": "تعذر تحديث دور المستخدم",
  "Save role": "حفظ الدور",
  "Office Operator": "موظف مكتب",
  "Field Operator": "موظف ميداني",
  Collector: "محصل",
  Customer: "عميل",

  // ── Common actions ───────────────────────────────────────────────────────
  Save: "حفظ",
  Cancel: "إلغاء",
  Delete: "حذف",
  Edit: "تعديل",
  Notes: "ملاحظات",
  "Internal notes": "ملاحظات داخلية",
  "Add a note": "إضافة ملاحظة",
  "Add note": "إضافة ملاحظة",
  "Save note": "حفظ الملاحظة",
  "Edit note": "تعديل الملاحظة",
  "Delete note": "حذف الملاحظة",
  "Delete this note?": "هل تريد حذف هذه الملاحظة؟",
  "This note will be permanently removed. Its deletion will be recorded in history.":
    "ستُحذف هذه الملاحظة نهائيًا، وسيُسجّل حذفها في السجل.",
  "Could not delete note": "تعذر حذف الملاحظة",
  "{count} kept (client archived)": "تم الاحتفاظ بـ {count} (العميل مؤرشف)",
  "Bills for archived clients cannot be changed":
    "لا يمكن تعديل فواتير العملاء المؤرشفين",
  "Billing waivers are unavailable for archived clients":
    "لا يمكن تغيير الإعفاءات للعملاء المؤرشفين",
  "Note deleted": "تم حذف الملاحظة",
  "Write an internal note…": "اكتب ملاحظة داخلية…",
  "Visible only to authorized staff. Up to 4,000 characters.":
    "مرئية للموظفين المصرح لهم فقط. حتى ٤٬٠٠٠ حرف.",
  "No notes yet": "لا توجد ملاحظات بعد",
  "Loading notes…": "جارٍ تحميل الملاحظات…",
  "Load more notes": "تحميل المزيد من الملاحظات",
  "Note added": "تمت إضافة الملاحظة",
  "Note updated": "تم تحديث الملاحظة",
  "Could not save note": "تعذر حفظ الملاحظة",
  "Added by {name} · {date}": "أضيفت بواسطة {name} · {date}",
  "Edited by {name}": "عُدلت بواسطة {name}",
  "Former user": "مستخدم سابق",
  View: "عرض",
  Close: "إغلاق",
  Search: "بحث",
  Actions: "الإجراءات",
  Status: "الحالة",
  Active: "نشط",
  Inactive: "غير نشط",
  Loading: "جارٍ التحميل…",
  Prev: "السابق",
  Next: "التالي",
  "Rows per page": "صفوف في الصفحة",
  "Page {page} · {count} records on this page":
    "الصفحة {page} · {count} سجلات في هذه الصفحة",
  "Enter at least 2 characters to search the full directory.":
    "أدخل حرفين على الأقل للبحث في الدليل بالكامل.",
  "Password status filtering applies to the current page only.":
    "ينطبق ترشيح حالة كلمة المرور على الصفحة الحالية فقط.",
  all: "الكل",
  records: "سجل",
  page: "صفحة",
  "Select all rows": "تحديد كل الصفوف",
  "Select row": "تحديد الصف",
  "{approved} of {total} approved": "تم اعتماد {approved} من {total}",
  "View upload note": "عرض ملاحظة الرفع",
  "{count} to review": "{count} بانتظار المراجعة",
  "{count} proposals": "{count} مقترحات",
  "View original photo": "عرض الصورة الأصلية",
  "More actions": "المزيد من الإجراءات",
  "No AI proposals for this photo.": "لا توجد قراءات مقترحة لهذه الصورة.",
  "Meter ID": "معرّف العداد",
  "Reading": "القراءة",
  "Confidence": "درجة الثقة",
  "Approve {meter}": "اعتماد قراءة العداد {meter}",
  "Correct reading": "القراءة الصحيحة",
  "Correct reading for {meter}": "القراءة الصحيحة للعداد {meter}",
  "Reject only": "رفض فقط",
  "AI proposal rejected; manual reading recorded": "تم رفض اقتراح الذكاء الاصطناعي وتسجيل القراءة اليدوية",
  "Reject {meter}": "رفض قراءة العداد {meter}",
  "Original photo": "الصورة الأصلية",
  "Fit photo": "ملاءمة الصورة",
  "Rotate photo": "تدوير الصورة",
  "Full screen": "ملء الشاشة",
  "Download original photo": "تنزيل الصورة الأصلية",
  "Photo controls": "أدوات التحكم بالصورة",
  "Zoom relative to fit": "التكبير نسبةً إلى الحجم الملائم",
  "Could not download the original photo.": "تعذّر تنزيل الصورة الأصلية.",
  "Open original photo": "فتح الصورة الأصلية",
  "Photo viewport": "منطقة عرض الصورة",
  "Original photo is unavailable.": "الصورة الأصلية غير متاحة.",
  "Loading photo…": "جارٍ تحميل الصورة…",
  "Resize column: {column}": "تغيير حجم العمود: {column}",
  "Drag to resize · double-click to reset":
    "اسحب لتغيير الحجم · انقر مرتين لإعادة الضبط",
  "View bill": "عرض الفاتورة",
  "Clear filters": "مسح عوامل التصفية",
  "View & edit cabinet": "عرض وتعديل الخزنة",
  "Delete cabinet": "حذف الخزنة",
  "Delete cabinet?": "حذف الخزنة؟",
  "This permanently removes {name} ({code}) from the directory. Cabinets with linked clients, cables, or switches cannot be deleted. This action cannot be undone.":
    "سيتم حذف {name} ({code}) نهائيًا من الدليل. لا يمكن حذف الخزنات المرتبطة بعملاء أو كابلات أو مفاتيح. لا يمكن التراجع عن هذا الإجراء.",
  "Edit client": "تعديل العميل",
  "Delete reading": "حذف القراءة",
  "Edit reading": "تعديل القراءة",
  "Reset password": "إعادة تعيين كلمة المرور",
  "Delete user": "حذف المستخدم",
  "Delete user {name}": "حذف المستخدم {name}",
  "Delete user account?": "هل تريد حذف حساب المستخدم؟",
  "This permanently removes {name}'s sign-in account. Bills, payments, readings, tasks, and audit history are retained.":
    "سيؤدي ذلك إلى إزالة حساب تسجيل دخول {name} نهائيًا. ستبقى الفواتير والدفعات والقراءات والمهام وسجل التدقيق محفوظة.",
  "Also archive the linked customer record, if one exists. Existing bills and payment history remain available to staff.":
    "أرشف سجل العميل المرتبط أيضًا إن وُجد. ستبقى الفواتير وسجل الدفعات متاحين للموظفين.",
  "User deleted and linked customer archived; financial history was kept.":
    "تم حذف المستخدم وأرشفة العميل المرتبط؛ تم الاحتفاظ بالسجل المالي.",
  "User deleted; related records were kept.":
    "تم حذف المستخدم؛ تم الاحتفاظ بالسجلات المرتبطة.",
  "User was created, but its audit event could not be saved. Do not retry account creation; contact an administrator.":
    "تم إنشاء المستخدم، لكن تعذر حفظ حدث التدقيق. لا تحاول إنشاء الحساب مرة أخرى؛ تواصل مع مسؤول.",
  "Password reset succeeded, but its audit event could not be saved. Do not retry; contact an administrator.":
    "نجحت إعادة تعيين كلمة المرور، لكن تعذر حفظ حدث التدقيق. لا تحاول مجددًا؛ تواصل مع مسؤول.",
  "Portal account was created, but its audit event could not be saved. Do not retry account creation; contact an administrator.":
    "تم إنشاء حساب البوابة، لكن تعذر حفظ حدث التدقيق. لا تحاول إنشاء الحساب مرة أخرى؛ تواصل مع مسؤول.",
  "Client was saved, but portal setup may have partially completed. Check Users and the client link before retrying.":
    "تم حفظ العميل، لكن قد يكون إعداد حساب البوابة قد اكتمل جزئيًا. تحقق من المستخدمين وربط العميل قبل إعادة المحاولة.",
  "Failed to delete user": "فشل حذف المستخدم",
  "Reject this pending collection": "رفض هذا التحصيل المعلق",
  Approve: "موافقة",
  Reject: "رفض",
  Collect: "تحصيل",
  Void: "إلغاء",
  "Pay: full, partial, or reopen": "دفع: كامل، جزئي، أو إعادة فتح",
  "Waive from billing": "إعفاء من الفوترة",
  "Remove waiver (resume billing)": "إلغاء الإعفاء (استئناف الفوترة)",
  "Delete cable": "حذف الكابل",
  "Delete switch": "حذف المفتاح",
  "Edit cable": "تعديل الكابل",
  "Edit switch": "تعديل المفتاح",
  "View cable history": "عرض سجل الكابل",
  "View switch history": "عرض سجل المفتاح",
  "Move to another client": "نقل إلى عميل آخر",
  "Move cable to another client": "نقل الكابل إلى عميل آخر",
  "Move switch to another client": "نقل المفتاح إلى عميل آخر",
  "View switch details": "عرض تفاصيل المفتاح",
  "View client details": "عرض تفاصيل العميل",
  "View cable details": "عرض تفاصيل الكابل",
  "Open cabinet details": "فتح تفاصيل الخزنة",
  "Record a payment — full or partial": "تسجيل دفعة — كاملة أو جزئية",
  "Payment options (full, partial, or reopen)":
    "خيارات الدفع (كامل، جزئي، أو إعادة فتح)",
  "Preview & print this receipt": "معاينة وطباعة الإيصال",

  // ── Page titles & subtitles ──────────────────────────────────────────────
  "Run your entire utility": "أدر منشأتك بالكامل",
  "Create, assign and track work across your team.":
    "أنشئ المهام ووزعها وتابعها مع فريقك.",
  "Filter tasks by assignee": "تصفية المهام حسب المكلّف",
  "Filter tasks by due date": "تصفية المهام حسب تاريخ الاستحقاق",
  "Assignee: everyone": "المكلّف: الجميع",
  "Your assigned tasks — move them as you work.":
    "مهامك المسندة إليك — حرّكها أثناء العمل.",
  Board: "اللوحة",
  List: "القائمة",
  Templates: "القوالب",
  "New task": "مهمة جديدة",
  "Delete all tasks": "حذف جميع المهام",
  "Delete ALL tasks?": "حذف جميع المهام؟",
  "This permanently removes every task in this workspace — including assigned ones. It cannot be undone.":
    "سيؤدي هذا إلى حذف جميع المهام في مساحة العمل نهائيًا — بما فيها المهام المسندة. لا يمكن التراجع.",
  "Showing {count} loaded tasks. Load more to include older tasks and update the counts.":
    "يتم عرض {count} مهمة محمّلة. حمّل المزيد لتضمين المهام الأقدم وتحديث الأعداد.",
  "Load more tasks": "تحميل المزيد من المهام",
  "Loaded {count} clients. Use Next to load more while searching.":
    "تم تحميل {count} عميلًا. استخدم «التالي» لتحميل المزيد أثناء البحث.",
  "Load more clients": "تحميل المزيد من العملاء",
  "Loaded {count} users. Search and filters cover loaded rows; use Next to include additional accounts.":
    "تم تحميل {count} مستخدم. يشمل البحث والتصفية الحسابات المحمّلة؛ استخدم «التالي» لتضمين حسابات إضافية.",
  "Loaded {count} users. Searches of 2+ characters and role filters cover the directory; shorter searches and password filtering cover loaded users. Use Next to include more accounts.":
    "تم تحميل {count} مستخدم. يشمل البحث من حرفين فأكثر والتصفية حسب الدور الدليل كاملًا؛ يشمل البحث الأقصر والتصفية حسب كلمة المرور المستخدمين المحمّلين. استخدم «التالي» لتضمين المزيد.",
  "Loaded {count} expenses. Year and currency filters apply before pagination; status and all-years month filters cover loaded rows. Totals, selection, and CSV export cover loaded rows; use Next to load more.":
    "تم تحميل {count} مصروف. تُطبّق عوامل التصفية حسب السنة والعملة قبل تقسيم الصفحات؛ بينما تشمل عوامل الحالة والشهر عبر كل السنوات الصفوف المحمّلة فقط. تشمل الإجماليات والتحديد وتصدير CSV الصفوف المحمّلة؛ استخدم «التالي» لتحميل المزيد.",
  "Load more users": "تحميل المزيد من المستخدمين",
  "Load more tenants": "تحميل المزيد من المؤسسات",
  "500+": "أكثر من 500",
  "Network metadata unavailable": "بيانات الشبكة غير متاحة",
  "Zone unavailable": "المنطقة غير متاحة",
  "Deleted {count} task(s)": "تم حذف {count} من المهام",
  "Deleted {count} task(s). More remain; run again to continue.":
    "تم حذف {count} من المهام. لا تزال هناك مهام أخرى؛ أعد العملية للمتابعة.",
  "Deleted {count} task(s) before deletion stopped. Run again to continue.":
    "تم حذف {count} من المهام قبل توقف الحذف. أعد العملية للمتابعة.",
  "Edit task": "تعديل المهمة",
  "View task details": "عرض تفاصيل المهمة",
  "Mark done": "تعليم كمكتمل",
  "Task image": "صورة المهمة",
  "Completion photos": "صور إنجاز المهمة",
  "Reopen task": "إعادة فتح المهمة",
  "Delete task": "حذف المهمة",
  "Open tasks": "مهام مفتوحة",
  Overdue: "متأخرة",
  Completed: "مكتملة",
  Todo: "للتنفيذ",
  "In progress": "قيد التنفيذ",
  Done: "منجزة",
  "Nothing here — drag a task over": "لا شيء هنا — اسحب مهمة إلى هنا",
  Nothing: "لا شيء",
  Everyone: "الجميع",
  "My tasks": "مهامي",
  "All priorities": "كل الأولويات",
  "Due: all dates": "الاستحقاق: كل التواريخ",
  Low: "منخفضة",
  Medium: "متوسطة",
  High: "عالية",
  Urgent: "عاجلة",
  Assignee: "المسؤول",
  Priority: "الأولوية",
  Created: "أُنشئت",
  "Created by": "أنشأها",
  Description: "الوصف",
  Title: "العنوان",

  // ── Tables / entities ────────────────────────────────────────────────────
  Client: "العميل",
  Code: "الرمز",
  Name: "الاسم",
  Phone: "الهاتف",
  Zone: "المنطقة",
  Address: "العنوان",
  Balance: "الرصيد",
  "Balance due": "الرصيد المستحق",
  "Balance unavailable": "الرصيد غير متاح",
  Unavailable: "غير متاح",
  "Summary unavailable beyond the safe record limit.":
    "الملخص غير متاح لتجاوز الحد الآمن للسجلات.",
  "Financial chart unavailable for mixed currencies.":
    "المخطط المالي غير متاح لاختلاف العملات.",
  "Financial chart unavailable because the source history exceeds the safe limit.":
    "المخطط المالي غير متاح لتجاوز سجل المصدر الحد الآمن.",
  "Bill and payment aggregate backfills are required for exact charts at this scale.":
    "يلزم استكمال ترحيل مجاميع الفواتير والدفعات لعرض مخططات دقيقة بهذا الحجم.",
  "Financial chart unavailable because the source contains invalid financial data.":
    "المخطط المالي غير متاح لوجود بيانات مالية غير صالحة في المصدر.",
  "Expense chart unavailable because expense history exceeds the safe limit.":
    "مخطط المصروفات غير متاح لتجاوز سجل المصروفات الحد الآمن.",
  "Expense aggregate backfill is required for this chart at larger scale.":
    "يلزم استكمال ترحيل مجاميع المصروفات لهذا المخطط عند زيادة حجم البيانات.",
  "Client and cabinet aggregate backfills are required for exact counts at this scale.":
    "يلزم استكمال ترحيل مجاميع العملاء والخزائن لعرض أعداد دقيقة بهذا الحجم.",
  "Complete client and cabinet summary rollups to show exact counts for the full workspace.":
    "أكمل ملخصات العملاء والخزائن لعرض الأعداد الدقيقة لكامل مساحة العمل.",
  "Exact workspace counts and financial charts remain unavailable until their historical aggregate backfills finish. If this message remains after reloading once the backfills report complete, ask your deployment administrator to verify this app and its Convex functions use the same deployment.":
    "تظل أعداد مساحة العمل الدقيقة والمخططات المالية غير متاحة حتى اكتمال عمليات ترحيل المجاميع التاريخية. إذا استمرت هذه الرسالة بعد إعادة تحميل الصفحة وبعد ظهور اكتمال عمليات الترحيل، فاطلب من مسؤول النشر التأكد من أن التطبيق ووظائف Convex يستخدمان النشر نفسه.",
  "Complete the overdue summary rollup to show exact totals for the full workspace.":
    "أكمل ملخص المتأخرات لعرض الإجماليات الدقيقة لكامل مساحة العمل.",
  "Loaded {count} records": "تم تحميل {count} سجلًا",
  "Total {count} records": "إجمالي السجلات: {count}",
  "Loaded {count} records · at least {pages} pages":
    "تم تحميل {count} سجلًا · ما لا يقل عن {pages} صفحات",
  "Total {count} records · {pages} pages":
    "إجمالي السجلات: {count} · عدد الصفحات {pages}",
  "Showing {count} matching loaded records":
    "عرض {count} سجلًا مطابقًا من السجلات المحملة",
  "{label}: {count} loaded · at least {pages} pages":
    "{label}: تم تحميل {count} · ما لا يقل عن {pages} صفحات",
  "{label}: {count} total · {pages} pages":
    "{label}: الإجمالي {count} · عدد الصفحات {pages}",
  Records: "السجلات",
  "More pages available": "تتوفر صفحات إضافية",
  "Expense chart unavailable because category count exceeds the safe limit.":
    "مخطط المصروفات غير متاح لتجاوز عدد الفئات الحد الآمن.",
  "Expense chart unavailable because source data is inconsistent.":
    "مخطط المصروفات غير متاح بسبب عدم اتساق بيانات المصدر.",
  Cabinet: "الخزنة",
  Location: "الموقع",
  GPS: "إحداثيات",
  Switch: "المفتاح",
  Type: "النوع",
  Billing: "الفوترة",
  "Client balance review": "مراجعة أرصدة العملاء",
  "Find saved client balances that differ from non-void bills minus approved payments. Only differences are listed; corrections are confirmed one client at a time and recorded in History.":
    "اعثر على أرصدة العملاء المحفوظة التي تختلف عن الفواتير غير الملغاة بعد طرح الدفعات المعتمدة. تُعرض الفروقات فقط، ويُؤكد التصحيح لكل عميل على حدة ويُسجل في السجل.",
  "Find balances needing review": "العثور على الأرصدة التي تحتاج إلى مراجعة",
  "Close review": "إغلاق المراجعة",
  "Checking clients for balance differences…":
    "جارٍ التحقق من وجود فروقات في أرصدة العملاء…",
  "All client balances match their bills and approved payments. No corrections need review.":
    "تتطابق أرصدة جميع العملاء مع فواتيرهم ودفعاتهم المعتمدة. لا توجد تصحيحات للمراجعة.",
  "Saved balance": "الرصيد المحفوظ",
  "Calculated balance": "الرصيد المحسوب",
  "Difference found": "يوجد فرق",
  "Search these mismatches by name or code…":
    "ابحث في الفروقات بالاسم أو الرمز…",
  "Showing {visible} of {total} balance differences found.":
    "عرض {visible} من أصل {total} فرقًا في الأرصدة.",
  "No clients match these filters.": "لا يوجد عملاء مطابقون لبحثك.",
  "Only mismatches are listed. Each correction is confirmed individually, and the server checks current bill and payment data before saving.":
    "تُعرض الفروقات فقط. يُؤكد كل تصحيح على حدة، ويتحقق الخادم من بيانات الفواتير والدفعات الحالية قبل الحفظ.",
  "Find more mismatches": "العثور على فروقات أخرى",
  "Review correction": "مراجعة التصحيح",
  "Confirm client balance correction": "تأكيد تصحيح رصيد العميل",
  "Set {name} ({code}) from {cached} to {calculated}? The server will verify the preview is still current and record this change in tenant history.":
    "هل تريد تغيير رصيد {name} ({code}) من {cached} إلى {calculated}؟ سيتحقق الخادم من أن المعاينة ما زالت حديثة ويسجل التغيير في سجل المؤسسة.",
  "No client selected.": "لم يتم اختيار عميل.",
  "Apply reviewed correction": "تطبيق التصحيح بعد المراجعة",
  "Balance correction recorded in history": "تم تسجيل تصحيح الرصيد في السجل",
  "Could not reconcile this balance": "تعذرت تسوية هذا الرصيد",
  "Cable code": "رمز الكابل",
  Price: "السعر",
  Amount: "المبلغ",
  Method: "الطريقة",
  cash: "نقدًا",
  transfer: "حوالة",
  pending: "معلق",
  approved: "معتمد",
  rejected: "مرفوض",
  open: "مفتوحة",
  partial: "جزئي",
  paid: "مدفوعة",
  void: "ملغاة",
  archived: "مؤرشف",
  suspended: "موقوف",
  operational: "تعمل",
  maintenance: "صيانة",
  offline: "متوقفة",
  Collected: "محصّل",
  Due: "المستحق",
  Period: "الفترة",
  "Bill #": "رقم الفاتورة",
  "Old value": "القيمة القديمة",
  "New value": "القيمة الجديدة",
  By: "بواسطة",
  When: "متى",
  Setting: "الإعداد",
  "All changes": "كل التغييرات",
  "USD → LBP rate": "سعر الدولار مقابل الليرة",
  TVA: "ضريبة القيمة المضافة",
  Clear: "مسح",
  "Delete everything": "حذف كل شيء",
  "No results": "لا توجد نتائج",
  "record(s)": "سجل",

  // ── Readings ─────────────────────────────────────────────────────────────
  "Meter readings": "قراءات العدادات",
  "Excel worksheet": "ورقة العمل",
  "Exit Excel mode": "الخروج من وضع Excel",
  "Record reading": "تسجيل قراءة",
  "Save reading": "حفظ القراءة",
  "Switch (consumption mode)": "المفتاح (وضع الاستهلاك)",
  "Search switch code…": "ابحث برمز المفتاح…",
  "Search client name or code…": "ابحث باسم العميل أو رمزه…",
  "Search client name, code or phone…":
    "ابحث باسم العميل أو رمزه أو رقم هاتفه…",
  "Search name, code, or phone…": "ابحث بالاسم أو الرمز أو رقم الهاتف…",
  "Search exact client code or phone…": "ابحث برمز العميل الكامل أو رقم هاتفه…",
  "Search name, phone or email…":
    "ابحث بالاسم أو رقم الهاتف أو البريد الإلكتروني…",
  "Search includes all cabinets; other filters apply to loaded results.":
    "يشمل البحث جميع الخزائن؛ أما عوامل التصفية الأخرى فتُطبّق على النتائج المحمّلة.",
  "Search, kind, and status filters apply across all cabinets before pagination.":
    "يُطبّق البحث ومرشّحا النوع والحالة على جميع الخزائن قبل تقسيم النتائج إلى صفحات.",
  "Search cabinet code or name…": "ابحث برمز الخزانة أو اسمها…",
  "Search name or code…": "ابحث بالاسم أو الرمز…",
  "View photo": "عرض الصورة",
  "View photo for {code}": "عرض صورة {code}",
  "Meter photo": "صورة العداد",
  "Search expense descriptions…": "ابحث في أوصاف المصروفات…",
  "Search cable code…": "ابحث برمز الكابل…",
  "Search and status filters apply across all TV cables before pagination.":
    "يُطبّق البحث ومرشّح الحالة على جميع كابلات التلفاز قبل تقسيم النتائج إلى صفحات.",
  "Search and status filters apply across all Internet cables before pagination.":
    "يُطبّق البحث ومرشّح الحالة على جميع كابلات الإنترنت قبل تقسيم النتائج إلى صفحات.",
  "Search, type, billing, and status filters apply across all switches before pagination.":
    "يُطبّق البحث ومرشّحات النوع والفوترة والحالة على جميع المفاتيح قبل تقسيم النتائج إلى صفحات.",
  "{loaded} of {total} TV cables loaded; code search covers this tenant.":
    "تم تحميل {loaded} من أصل {total} كابل تلفزيون؛ ويشمل البحث بالرمز مساحة العمل هذه.",
  "{loaded} of {total} switches loaded; code search covers this tenant.":
    "تم تحميل {loaded} من أصل {total} مفتاحًا؛ ويشمل البحث بالرمز مساحة العمل هذه.",
  "Search task titles…": "ابحث في عناوين المهام…",
  "Type at least 2 characters to search.": "أدخل حرفين على الأقل للبحث.",
  "Type at least 2 characters to search the full directory.":
    "أدخل حرفين على الأقل للبحث في الدليل بالكامل.",
  "Type at least {count} characters to search the full directory.":
    "أدخل {count} أحرف على الأقل للبحث في الدليل بالكامل.",
  "No cabinets found.": "لم يتم العثور على خزائن.",
  "No clients found.": "لم يتم العثور على عملاء.",
  "Select a client and cabinet first.": "اختر عميلًا وخزانة أولًا.",
  "Select a client first.": "اختر عميلًا أولًا.",
  "No active consumption switches found.":
    "لم يتم العثور على مفاتيح استهلاك نشطة.",
  "Load more readings": "تحميل المزيد من القراءات",
  "Load more history": "تحميل المزيد من السجل",
  "Showing {count} history entries": "عرض {count} من عناصر السجل",
  "Showing {loaded} of {total} price-change history entries":
    "عرض {loaded} من أصل {total} من سجلات تغييرات الأسعار",
  "Showing {count} loaded price-change history entries; exact total exceeds the safe count limit.":
    "يتم عرض {count} من سجلات تغييرات الأسعار المحمّلة؛ يتجاوز العدد الدقيق حد العد الآمن.",
  "Load more payments": "تحميل المزيد من الدفعات",
  "Showing {count} readings": "عرض {count} قراءة",
  "Showing {loaded} of {total} readings": "عرض {loaded} من أصل {total} قراءة",
  "Showing {count} loaded readings; exact total is temporarily unavailable.":
    "يتم عرض {count} قراءة محمّلة؛ العدد الدقيق غير متاح مؤقتًا.",
  "Consumption history is too large to summarize safely.":
    "سجل الاستهلاك كبير جدًا بحيث لا يمكن تلخيصه بأمان.",
  "Load more cables": "تحميل المزيد من الكابلات",
  "Showing {count} loaded network assets; search and filters apply to loaded rows.":
    "عرض {count} من أصول الشبكة المحمّلة؛ يقتصر البحث والتصفية على الصفوف المحمّلة.",
  "{loaded} of {total} TV cables loaded; search and filters apply to loaded rows.":
    "تم تحميل {loaded} من أصل {total} من كابلات التلفاز؛ يقتصر البحث والتصفية على الصفوف المحمّلة.",
  "Showing {count} loaded TV cables; exact total is unavailable until the count backfill completes.":
    "يتم عرض {count} كابل تلفاز محمّل؛ لا يتوفر العدد الدقيق حتى اكتمال تعبئة بيانات العد.",
  "{loaded} of {total} switches loaded; search and filters apply to loaded rows.":
    "تم تحميل {loaded} من أصل {total} من المفاتيح؛ يقتصر البحث والتصفية على الصفوف المحمّلة.",
  "Showing {count} loaded switches; exact total is unavailable until the count backfill completes.":
    "يتم عرض {count} مفتاحًا محمّلًا؛ لا يتوفر العدد الدقيق حتى اكتمال تعبئة بيانات العد.",
  "Load more cabinets": "تحميل المزيد من الخزائن",
  "Load more switches": "تحميل المزيد من المفاتيح",
  "Load more uploads": "تحميل المزيد من الرفع",
  "Cables loaded": "الكابلات المحمّلة",
  "Switches loaded": "المفاتيح المحمّلة",
  "Clients loaded": "العملاء المحمّلون",
  "Showing {count} loaded rows; load more to see additional attached assets.":
    "يتم عرض {count} صفًا محمّلًا؛ حمّل المزيد لرؤية الأصول المرفقة الأخرى.",
  "Loading switches…": "جارٍ تحميل المفاتيح…",
  "Loading cables…": "جارٍ تحميل الكابلات…",
  "{count} cabinets loaded": "تم تحميل {count} خزنة",
  "{count} switches loaded": "تم تحميل {count} مفتاحًا",
  "{count} TV cables loaded": "تم تحميل {count} كابل تلفاز",
  "Map and tree data are limited to the loaded pages until more are loaded.":
    "تقتصر بيانات الخريطة والشجرة على الصفحات المحمّلة إلى حين تحميل المزيد.",
  "Connection and status data are limited to loaded pages. Cabinet capacity and client counts load automatically for the visible pages.":
    "تقتصر بيانات الاتصال والحالة على الصفحات المحمّلة. تُحمّل سعة الخزائن وأعداد العملاء تلقائيًا للصفحات الظاهرة.",
  "Current meter value": "قراءة العداد الحالية",
  Current: "الحالية",
  kWh: "ك.و.س",
  Source: "المصدر",
  Manual: "يدوي",
  "No readings for this period.": "لا توجد قراءات لهذه الفترة.",
  "Meter reading worksheet": "ورقة قراءات العدادات",
  "All zones": "كل المناطق",
  "All collectors": "كل المحصلين",
  "Showing {count} loaded switches; filters and exports use loaded rows.":
    "يتم عرض {count} مفتاحًا محمّلًا؛ تستخدم عوامل التصفية والتصدير الصفوف المحمّلة فقط.",
  "Export loaded rows to Excel": "تصدير الصفوف المحمّلة إلى Excel",
  "Print blank sheet for loaded switches": "طباعة ورقة فارغة للمفاتيح المحمّلة",
  "Print loaded rows with kWh": "طباعة الصفوف المحمّلة مع الك.و.س",
  "Zone filter": "تصفية المنطقة",
  "Collector filter": "تصفية المحصل",
  "Export to Excel": "تصدير إلى Excel",
  "Import edits from Excel": "استيراد التعديلات من Excel",
  done: "منجز",
  Print: "طباعة",
  "Save all": "حفظ الكل",

  // ── Collections / Bills ──────────────────────────────────────────────────
  "Review collected payments and approve them. Bills flip to paid automatically.":
    "راجع التحصيلات ووافق عليها. تتحول الفواتير إلى مدفوعة تلقائيًا.",
  "Your submitted collections and their review status.":
    "تحصيلاتك المرسلة وحالتها.",
  "Your totals cover loaded records. Use Next to include older collections.":
    "الإجماليات تشمل السجلات المحمّلة. استخدم التالي لعرض التحصيلات الأقدم.",
  "Collected by": "حصّله",
  Recorded: "تاريخ التسجيل",
  "Last 24 hours": "آخر 24 ساعة",
  "Last 7 days": "آخر 7 أيام",
  "Last 30 days": "آخر 30 يومًا",
  "Older than 30 days": "أقدم من 30 يومًا",
  "No zone": "بدون منطقة",
  "Approve all": "الموافقة على الكل",
  "Pending selected": "المعلق المحدد",
  "Bill details": "تفاصيل الفاتورة",

  // ── Expenses ─────────────────────────────────────────────────────────────
  "Add expense": "إضافة مصروف",
  "Export CSV": "تصدير CSV",
  Categories: "الفئات",
  Category: "الفئة",
  Reference: "المرجع",
  Date: "التاريخ",
  "Total spent": "إجمالي المصروف",
  "Total expenses": "إجمالي المصروفات",
  "Loaded expenses": "المصروفات المحمّلة",
  "Only JPEG, PNG, WebP, and PDF attachments are allowed":
    "يُسمح فقط بمرفقات JPEG وPNG وWebP وPDF",
  "Attachment must be smaller than 10 MB":
    "يجب أن يكون حجم المرفق أقل من 10 ميغابايت",
  "Delete this expense?": "هل تريد حذف هذا المصروف؟",
  "Archive this category?": "هل تريد أرشفة هذه الفئة؟",
  "Delete this category?": "هل تريد حذف هذه الفئة؟",
  "Failed to archive category": "فشلت أرشفة الفئة",
  "This permanently removes the selected expense. It cannot be undone.":
    "سيؤدي ذلك إلى حذف المصروف المحدد نهائيًا. لا يمكن التراجع عن ذلك.",
  "Loading categories…": "جارٍ تحميل الفئات…",
  "No expense categories configured yet.": "لم يتم إعداد فئات للمصروفات بعد.",
  "Archived categories keep their history and cannot be selected for new expenses.":
    "تحتفظ الفئات المؤرشفة بسجلها ولا يمكن اختيارها للمصروفات الجديدة.",
  "Only categories with no recorded expenses can be deleted. This cannot be undone.":
    "يمكن حذف الفئات التي لا تحتوي على مصروفات مسجلة فقط. لا يمكن التراجع عن ذلك.",
  "Restore default expense categories?":
    "هل تريد استعادة فئات المصروفات الافتراضية؟",
  "Missing defaults will be added and archived defaults will be restored. Existing expenses remain linked to their categories.":
    "ستُضاف الفئات الافتراضية المفقودة وستُستعاد الفئات المؤرشفة. ستبقى المصروفات الحالية مرتبطة بفئاتها.",
  "Restore defaults": "استعادة الافتراضي",
  "Add categories or archive unused ones. Names of categories with recorded expenses are locked to preserve history.":
    "أضف فئات أو أرشف غير المستخدمة. تُقفل أسماء الفئات التي تحتوي على مصروفات مسجلة للحفاظ على السجل.",

  // ── Settings ─────────────────────────────────────────────────────────────
  Currency: "العملة",
  "Default TV cable fee": "رسوم كابل التلفاز الافتراضية",
  "Default TV cable fee (USD)": "رسوم كابل التلفاز الافتراضية (دولار أمريكي)",
  "Price per kWh (LBP)": "السعر لكل ك.و.س (ليرة لبنانية)",
  "Fixed cost per switch (LBP)": "التكلفة الثابتة لكل مفتاح (ليرة لبنانية)",
  "Fixed cost (LBP)": "التكلفة الثابتة (ليرة لبنانية)",
  "USD → LBP exchange rate": "سعر صرف الدولار مقابل الليرة",
  "Bill receipt": "إيصال الفاتورة",
  "Set the landscape paper size used by web and mobile bill statements. The default is 210 × 98 mm.":
    "حدد مقاس الورق الأفقي لإيصالات الفواتير على الويب والهاتف. المقاس الافتراضي 210 × 98 مم.",
  "Company phone numbers": "أرقام هواتف الشركة",
  "Company phone {number}": "هاتف الشركة {number}",
  "Remove company phone {number}": "حذف هاتف الشركة {number}",
  "Add company phone": "إضافة هاتف للشركة",
  "e.g. +961 1 234 567": "مثال: +961 1 234 567",
  "Width (mm)": "العرض (مم)",
  "Height (mm)": "الارتفاع (مم)",
  "Paper must be landscape. Changes apply when any bill is printed, including older bills.":
    "يجب أن يكون مقاس الورق أفقيًا. تُطبق التغييرات عند طباعة أي فاتورة، بما فيها الفواتير القديمة.",
  "USD → LBP rate is required for bill generation": "سعر صرف الدولار مقابل الليرة مطلوب لإنشاء الفواتير",
  "How many LBP one US dollar buys. Required for new bills; each bill keeps the rate used to generate it.": "عدد الليرات اللبنانية التي يساويها الدولار الأمريكي. مطلوب للفواتير الجديدة، وتحتفظ كل فاتورة بسعر الصرف المستخدم عند إنشائها.",
  "Searching…": "جارٍ البحث…",
  "Bill due days": "أيام استحقاق الفاتورة",
  "Station status": "حالة المحطة",
  "Distribution zones": "مناطق التوزيع",
  Appearance: "المظهر",
  Theme: "السمة",
  "Save settings": "حفظ الإعدادات",
  "TVA / VAT (optional)": "ضريبة القيمة المضافة (اختياري)",
  "Charge TVA on bills": "فرض الضريبة على الفواتير",
  "TVA rate (%)": "نسبة الضريبة (%)",
  "Switch type prices (fixed mode)": "أسعار أنواع المفاتيح (وضع ثابت)",
  "Add zone": "إضافة منطقة",
  "Zone staff": "موظفو المنطقة",
  "Add staff": "إضافة موظف",
  Model: "النموذج",
  "Gemini API key (optional)": "مفتاح Gemini (اختياري)",
  "Custom instructions (optional)": "تعليمات مخصصة (اختياري)",
  "Phone number ID": "معرّف رقم الهاتف",
  "Access token": "رمز الوصول",
  "WhatsApp sender number": "رقم المرسل واتساب",
  "WhatsApp messages (Meta Cloud API)": "رسائل واتساب (Meta Cloud API)",
  "AI agent (meter photo reading)": "الوكيل الذكي (قراءة صور العدادات)",
  "Save failed": "فشل الحفظ",

  // ── Toasts / messages ────────────────────────────────────────────────────
  "Settings saved — applies to the next billing run":
    "تم حفظ الإعدادات — تُطبق على دورة الفوترة القادمة",
  "Client created": "تم إنشاء العميل",
  "Client updated": "تم تحديث العميل",
  "Client removed": "تم حذف العميل",
  "Cabinet removed": "تم حذف الخزنة",
  "Cable removed": "تم حذف الكابل",
  "Switch removed": "تم حذف المفتاح",
  "Reading removed": "تم حذف القراءة",
  "Reading recorded": "تم تسجيل القراءة",
  "Reading updated": "تم تحديث القراءة",
  "Task created": "تم إنشاء المهمة",
  "Task updated": "تم تحديث المهمة",
  "Task deleted": "تم حذف المهمة",
  "Expense deleted": "تم حذف المصروف",
  "Collection approved": "تم اعتماد التحصيل",
  "Collection rejected": "تم رفض التحصيل",
  "Bill voided": "تم إلغاء الفاتورة",
  "TV cable created": "تم إنشاء كابل التلفاز",
  "Cable updated": "تم تحديث الكابل",
  "Switch created": "تم إنشاء المفتاح",
  "Switch updated": "تم تحديث المفتاح",
  "User created": "تم إنشاء المستخدم",
  "Nothing to approve": "لا شيء للموافقة عليه",
  Failed: "فشل",
  "Update failed": "فشل التحديث",
  "Delete failed": "فشل الحذف",
  "Move failed": "فشل النقل",
  "Invalid phone number or password": "رقم الهاتف أو كلمة المرور غير صحيحة",

  // ── Overview ──────────────────────────────────────────────────────────────
  "My account": "حسابي",
  "Your bills, payments, and services at a glance.":
    "فواتيرك ومدفوعاتك وخدماتك في لمحة.",
  "live utility metrics": "مؤشرات المرافق المباشرة",
  Station: "المحطة",
  "Billed ({period})": "المفوتر ({period})",
  "Collected (paid)": "المحصّل (مدفوع)",
  "Collection progress": "تقدّم التحصيل",
  "Collected against billed for the selected period.":
    "المحصّل مقابل المفوتر للفترة المحددة.",
  "Collection rate": "نسبة التحصيل",
  "Mixed currencies": "عملات مختلطة",
  "of billed": "من المفوتر",
  bills: "فواتير",
  "Active clients": "العملاء النشطون",
  "Power Flow": "تدفق الكهرباء",
  "View all switches": "عرض جميع القواطع",
  "Network diagram": "مخطط الشبكة",
  "Browse recorded connections and test a what-if outage.": "تصفّح التوصيلات المسجّلة وحاكِ انقطاع الخدمة.",
  "Fit network": "احتواء الشبكة",
  "Reset layout": "إعادة ضبط التخطيط",
  "Drag an object to move it. Select it for details.": "اسحب العنصر لتحريكه، أو حدّده لعرض تفاصيله.",
  "Click for details. Double-click a cabinet to trace. Scroll to zoom.": "انقر لعرض التفاصيل. انقر نقراً مزدوجاً على الخزانة لتتبّعها. مرّر للتكبير أو التصغير.",
  "Trace connections": "تتبّع التوصيلات",
  "Connection trace": "تتبّع التوصيلات",
  "Clear trace": "مسح التتبّع",
  "Show switch counts": "إظهار عدد المفاتيح",
  "Show customer counts": "إظهار عدد العملاء",
  "Expand branch": "توسيع الفرع",
  "Collapse branch": "طي الفرع",
  "Simulation active": "المحاكاة نشطة",
  "Reset simulation": "إعادة ضبط المحاكاة",
  "Hide devices": "إخفاء الأجهزة",
  "Load more devices": "تحميل المزيد من الأجهزة",
  "No connected devices.": "لا توجد أجهزة متصلة.",
  "No cabinets to display.": "لا توجد خزائن لعرضها.",
  "View connected source": "عرض المصدر المتصل",
  "Show connected devices": "عرض الأجهزة المتصلة",
  "Restore in simulation": "استعادة الخدمة في المحاكاة",
  "Recorded topology": "توصيلات الشبكة المسجّلة",
  "Previous page": "الصفحة السابقة",
  "Next page": "الصفحة التالية",
  "Explore electricity cabinets and their assigned switches.": "استعرض خزائن الكهرباء والمفاتيح المرتبطة بها.",
  "No electricity cabinets loaded.": "لم تُحمّل أي خزائن كهرباء.",
  "No switches assigned to this cabinet.": "لا توجد مفاتيح مرتبطة بهذه الخزانة.",
  "Recorded connection": "توصيل مسجّل",
  "Status unavailable": "الحالة غير متوفرة",
  "Equipment marked inactive": "معدات مسجّلة كغير نشطة",
  "Equipment records only. No live telemetry.": "سجلات المعدات فقط. لا تتوفر قياسات لحظية.",
  "Illustrative simulation": "محاكاة توضيحية",
  "Follow the supply path from generators to cabinets and homes.": "تتبّع مسار التغذية من المولدات إلى خزائن التوزيع والمنازل.",
  "Play animation": "تشغيل الحركة",
  "Pause animation": "إيقاف الحركة مؤقتًا",
  "Reset outage simulation": "إعادة ضبط محاكاة الانقطاع",
  "Simulate east outage": "محاكاة انقطاع التغذية في الشرق",
  "Isometric example electrical network": "نموذج ثلاثي الأبعاد لشبكة كهربائية",
  "Generation": "التوليد",
  "Distribution": "التوزيع",
  "Homes": "المنازل",
  "Generator": "مولّد",
  "Generator 01": "المولّد 01",
  "Generator 02": "المولّد 02",
  "Main cabinet": "الخزانة الرئيسية",
  "North cabinet": "خزانة الشمال",
  "East cabinet": "خزانة الشرق",
  "North homes": "منازل الشمال",
  "East homes": "منازل الشرق",
  "Distribution cabinet": "خزانة توزيع",
  "Residential branch": "فرع سكني",
  "Power Flow asset details": "تفاصيل عناصر شبكة الكهرباء",
  "Select an asset": "اختر عنصرًا",
  "Simulated supply interrupted": "انقطاع التغذية في المحاكاة",
  "Simulated supply path active": "مسار التغذية متصل في المحاكاة",
  "Sample homes without supply": "المنازل دون تغذية في النموذج",
  "{affected} of {total}": "{affected} من {total}",
  "Supply path": "مسار التغذية",
  "Interrupted in simulation": "انقطاع في المحاكاة",
  "Example network. No live telemetry.": "شبكة توضيحية دون بيانات لحظية.",
  "Total clients": "إجمالي العملاء",
  "Suspended or archived": "موقوفون أو مؤرشفون",
  "Check balances": "تحقّق من الأرصدة",
  "Check saved balances against bills and approved payments.": "قارن الأرصدة المحفوظة بالفواتير والمدفوعات المعتمدة.",
  "need attention": "تحتاج انتباهًا",
  "Billed vs collected — last 6 months": "المفوتر مقابل المحصّل — آخر 6 أشهر",
  Billed: "المفوتر",
  "right axis": "المحور الأيمن",
  Outstanding: "المتبقي",
  "Payments this month": "مدفوعات هذا الشهر",
  Cash: "نقدي",
  Transfer: "حوالة",
  "No approved payments yet this month.":
    "لا توجد مدفوعات معتمدة هذا الشهر بعد.",
  "Collection health ({period})": "صحة التحصيل ({period})",
  "No bills for this period yet.": "لا فواتير لهذه الفترة بعد.",
  "Fully paid": "مدفوعة بالكامل",
  "Partially paid": "مدفوعة جزئيًا",
  "Still open": "لا تزال مفتوحة",
  "Expenses by category": "المصاريف حسب الفئة",
  "View all": "عرض الكل",
  "No expenses recorded yet.": "لا مصاريف مسجلة بعد.",
  "Activity feed (realtime)": "آخر الأنشطة (مباشر)",
  "No activity yet. Load demo data to explore the full flow: users, clients, cables & switches, bills, collections.":
    "لا نشاط بعد. حمّل بيانات تجريبية لاستكشاف كامل التدفق: المستخدمون، العملاء، الكابلات والمفاتيح، الفواتير، التحصيلات.",
  "Demo data already exists; no records were added.":
    "البيانات التجريبية موجودة بالفعل؛ لم تتم إضافة أي سجلات.",
  "Demo users created: {creds}": "تم إنشاء مستخدمين تجريبيين: {creds}",
  "Seeding…": "جارٍ التحميل…",
  "Load demo data": "تحميل بيانات تجريبية",
  "Seeding failed": "فشل تحميل البيانات",
  "Quick actions": "إجراءات سريعة",
  "Job schedules": "جداول المهام",
  "Schedule saved": "تم حفظ الجدول",
  "Enabled": "مفعّل",
  "minutes": "دقيقة",
  "How often each background job runs (1–1440 minutes). Shorter intervals increase database usage.": "عدد مرات تشغيل كل مهمة في الخلفية (١–١٤٤٠ دقيقة). الفترات الأقصر تزيد استخدام قاعدة البيانات.",
  "AI meter uploads": "رفع قراءات العدادات بالذكاء الاصطناعي",
  "WhatsApp reminder recovery": "استرداد تذكيرات واتساب",
  "Job log pruning": "تنظيف سجلات المهام",
  "Search quick actions...": "ابحث في الإجراءات السريعة...",
  "No actions found.": "لا توجد إجراءات.",
  "Manage clients": "إدارة العملاء",
  "Cables & switches": "الكابلات والمفاتيح",
  "Generate bills": "إنشاء الفواتير",
  "Generate current bill": "إنشاء فاتورة الشهر الحالي",
  "Approve collections": "اعتماد التحصيلات",
  "Team tasks": "مهام الفريق",
  "TV cables": "كابلات التلفاز",
  Switches: "المفاتيح",
  "Your electricity consumption (kWh)": "استهلاكك للكهرباء (ك.و.س)",
  "No meter readings for your account yet.": "لا قراءات عدادات لحسابك بعد.",
  "Loading charts…": "جارٍ تحميل الرسوم…",
  "Loading…": "جارٍ التحميل…",
  "Sort by": "الفرز حسب",
  "Ascending": "تصاعدي",
  "Descending": "تنازلي",
  "Simulation and impact": "المحاكاة والأثر",
  "This workspace is no longer available": "مساحة العمل هذه لم تعد متاحة",
  "Exit to platform overview": "الخروج إلى نظرة عامة على المنصة",
  "Could not exit the workspace": "تعذّر الخروج من مساحة العمل",
  "Your account is not linked to a client record yet. Please contact your operator.":
    "حسابك غير مرتبط بسجل عميل بعد. يرجى التواصل مع موظفك.",

  // ── Cabinets ──────────────────────────────────────────────────────────────
  "Cabinet created": "تم إنشاء الخزنة",
  "Cabinet updated": "تم تحديث الخزنة",
  "Failed to save cabinet": "فشل حفظ الخزنة",
  "Status → {status}": "الحالة ← {status}",
  Kind: "النوع",
  TV: "تلفاز",
  Electricity: "كهرباء",
  "Click to change status": "انقر لتغيير الحالة",
  "New cabinet": "خزنة جديدة",
  "Edit cabinet": "تعديل الخزنة",
  "Save changes": "حفظ التغييرات",
  "Create cabinet": "إنشاء الخزنة",
  "GPS latitude": "خط العرض GPS",
  "GPS longitude": "خط الطول GPS",
  "Connected from": "متصل من",
  optional: "اختياري",
  "None — fed directly from the grid": "لا شيء — يُغذّى مباشرة من الشبكة",
  "Search cabinet…": "ابحث عن خزنة…",
  "Search cabinet code…": "ابحث برمز الخزنة…",
  "Leave empty for a grid-fed root cabinet. Pick the cabinet that feeds this one to build the distribution tree.":
    "اتركه فارغًا لخزنة جذرية تُغذّى من الشبكة. اختر الخزنة التي تُغذّي هذه لبناء شجرة التوزيع.",
  "No zones configured — define them in Settings → Zones.":
    "لا مناطق مضبوطة — عرّفها من الإعدادات ← المناطق.",
  "TV and electricity distribution cabinets — click a code for the full detail view.":
    "خزائن توزيع التلفاز والكهرباء — انقر على الرمز لعرض التفاصيل الكاملة.",
  "All cabinets": "كل الخزائن",
  Connections: "الاتصالات",
  "Device count unavailable": "عدد الأجهزة غير متاح",
  "Search and filters apply to loaded cabinets only.":
    "ينطبق البحث والتصفية على الخزائن المحمّلة فقط.",
  "Loaded: {count}": "المحمّل: {count}",
  "Distribution tree — which cabinet feeds which. {count} visible root cabinet(s) fed directly from the grid.":
    "شجرة التوزيع — أي خزنة تغذي غيرها. {count} خزنة جذرية ظاهرة تتغذى مباشرة من الشبكة.",
  "This tree shows loaded cabinets only; upstream and downstream links may be incomplete until all pages are loaded.":
    "تعرض هذه الشجرة الخزائن المحمّلة فقط؛ قد لا تكتمل الروابط حتى تحميل جميع الصفحات.",
  "Upstream cabinet is outside the loaded pages":
    "الخزنة المغذّية غير موجودة في الصفحات المحمّلة",
  "Search code, name, location…": "ابحث برمز أو اسم أو موقع…",
  "No cabinets yet. Create your first TV or electricity cabinet.":
    "لا خزائن بعد. أنشئ أول خزنة تلفاز أو كهرباء.",
  "Loading connections…": "جارٍ تحميل الاتصالات…",
  "Distribution tree — which cabinet feeds which. {count} root cabinet(s) fed directly from the grid.":
    "شجرة التوزيع — أي خزنة تُغذّي أيًّا منها. {count} خزنة جذرية تُغذّى مباشرة من الشبكة.",
  "No connections defined yet — edit a cabinet and pick “Connected from” to link it to its upstream cabinet.":
    "لا اتصالات بعد — عدّل خزنة واختر «متصل من» لربطها بالخزنة المغذية.",
  "fed from": "تُغذّى من",
  "grid-fed root cabinet": "خزنة جذرية من الشبكة",
  feeds: "تُغذّي",
  "{count} switch(es) not functioning": "{count} مفتاح غير عامل",
  "This cabinet is offline": "هذه الخزنة متوقفة عن العمل",
  "A cabinet or switch deeper in this branch needs attention":
    "توجد خزنة أو مفتاح في مستوى أعمق من هذا الفرع يحتاج إلى الانتباه",
  "{code}, {status}, zone {zone}": "{code}، {status}، المنطقة {zone}",
  "{label} ({code}) — click for cabinet details":
    "{label} ({code}) — انقر لعرض تفاصيل الخزنة",
  "under maintenance": "قيد الصيانة",
  clients: "العملاء",
  "Show {count} connected cabinets": "إظهار {count} خزائن متصلة",
  "Hide {count} connected cabinets": "إخفاء {count} خزائن متصلة",
  "No cabinets yet — create cabinets and set “Connected from” to see the feed hierarchy here.":
    "لا توجد خزائن بعد — أنشئ خزائن وحدد «متصل من» لعرض تسلسل التغذية هنا.",
  cabinets: "الخزائن",
  "grid feeds": "تغذية الشبكة",
  "in maintenance": "قيد الصيانة",
  Legend: "مفتاح الخريطة",
  "active path": "المسار النشط",
  "Hide minimap": "إخفاء الخريطة المصغرة",
  Minimap: "الخريطة المصغرة",
  "Show all types": "إظهار كل الأنواع",
  "0 of {total}": "0 من {total}",
  "{index} of {total}": "{index} من {total}",
  "Previous match": "النتيجة السابقة",
  "Next match": "النتيجة التالية",
  "Fit all cabinets in view": "احتواء كل الخزائن في العرض",
  "Exit full screen (Esc)": "الخروج من ملء الشاشة (Esc)",
  "Check cabinet {code}": "فحص الخزنة {code}",
  "Create a task": "إنشاء مهمة",
  "The task is created for this tenant and can be assigned from the Tasks page.":
    "ستُنشأ المهمة لهذا المستأجر ويمكن تعيينها من صفحة المهام.",
  "Created from the network map for cabinet {code} ({zone}).":
    "أُنشئت من خريطة الشبكة للخزنة {code} ({zone}).",
  "Close panel": "إغلاق اللوحة",
  Capacity: "السعة",
  "Linked clients": "العملاء المرتبطون",
  "No downstream cabinets": "لا توجد خزائن لاحقة",
  "View cabinet": "عرض الخزنة",

  // ── Clients / ClientDetail ────────────────────────────────────────────────
  "Client created — portal account ready, share the password now (it must be changed at first sign-in)":
    "تم إنشاء العميل — حساب البوابة جاهز، شارك كلمة المرور الآن (يجب تغييرها عند أول دخول)",
  "Phone number is required to create the portal account":
    "رقم الهاتف مطلوب لإنشاء حساب البوابة",
  "Temporary password must be at least 8 characters":
    "كلمة المرور المؤقتة يجب ألا تقل عن 8 أحرف",
  "Failed to save client": "فشل حفظ العميل",
  "Client {status}": "العميل {status}",
  "{name} is now waived — no bills will be generated for them":
    "{name} الآن معفى — لن تُنشأ له فواتير",
  "{name} is back on normal billing": "{name} عاد إلى الفوترة العادية",
  "Send WhatsApp reminder": "إرسال تذكير واتساب",
  "Link portal user": "ربط مستخدم البوابة",
  "Toggle payment waiver": "تبديل الإعفاء من الدفع",
  "Remove payment waiver (resume billing)":
    "إلغاء الإعفاء من الدفع (استئناف الفوترة)",
  "Waive from payment (no bills generated)": "إعفاء من الدفع (لا تُنشأ فواتير)",
  "Archive client (keeps billing history)": "أرشفة العميل (يحتفظ بسجل الفوترة)",
  "Archive client": "أرشفة العميل",
  "Reactivate client": "إعادة تنشيط العميل",
  "Manage customer accounts — name, family, address, building, street. Click a code for the full detail view.":
    "أدر حسابات العملاء — الاسم، العائلة، العنوان، البناء، الشارع. انقر على الرمز لعرض التفاصيل الكاملة.",
  "Notify clients": "إشعار العملاء",
  "New client": "عميل جديد",
  "Update the client's account details.": "حدّث تفاصيل حساب العميل.",
  "The account code is generated automatically.": "يُنشأ رمز الحساب تلقائيًا.",
  "First name": "الاسم الأول",
  Family: "العائلة",
  Building: "البناء",
  Street: "الشارع",
  "Create customer portal account": "إنشاء حساب بوابة للعميل",
  "The client signs in with this phone number to view their bills.":
    "يدخل العميل برقم الهاتف هذا لعرض فواتيره.",
  "Temporary password": "كلمة مرور مؤقتة",
  "min. 8 characters — share with the client":
    "8 أحرف على الأقل — شاركها مع العميل",
  "They will be asked to change it at first sign-in.":
    "سيُطلب منه تغييرها عند أول دخول.",
  "Create client": "إنشاء العميل",
  "Enter the phone number of a user created on the Users page. They will see this client's bills in their portal.":
    "أدخل رقم هاتف مستخدم أنشئ في صفحة المستخدمين. سيرى فواتير هذا العميل في بوابته.",
  "User phone number": "رقم هاتف المستخدم",
  "Customer linked": "تم ربط العميل",
  "Link failed": "فشل الربط",
  "Link user": "ربط المستخدم",
  "Filter by zone": "تصفية حسب المنطقة",
  "Filter by year": "تصفية حسب السنة",
  "Filter by month": "تصفية حسب الشهر",
  "Filter by currency": "تصفية حسب العملة",
  "Filter by status": "تصفية حسب الحالة",
  "Filter by job": "تصفية حسب المهمة",
  "Filter by level": "تصفية حسب المستوى",
  "Search logs": "ابحث في السجل",
  "Filter by cabinet": "تصفية حسب الخزنة",
  "Zone: all": "المنطقة: الكل",
  "Cabinet: all": "الخزنة: الكل",
  "Clear network filters": "مسح فلاتر الشبكة",
  "Search name, code or address…": "ابحث بالاسم أو الرمز أو العنوان…",
  "No clients yet. Create your first client account.":
    "لا عملاء بعد. أنشئ أول حساب عميل.",
  Paid: "مدفوعة",
  Unpaid: "غير مدفوعة",
  Total: "الإجمالي",
  State: "الحالة",
  Pay: "دفع",
  Receipt: "إيصال",
  overdue: "متأخرة",
  "Enter a valid collected amount (e.g. 8.50)":
    "أدخل مبلغًا محصّلًا صحيحًا (مثل 8.50)",
  "Collected amount must be zero or more":
    "المبلغ المحصّل يجب أن يكون صفرًا أو أكثر",
  'Collected must be less than the bill total ({total}) — use "paid in full" instead':
    "يجب أن يكون المحصّل أقل من إجمالي الفاتورة ({total}) — استخدم «دفع كامل» بدلًا من ذلك",
  "Bill {num} marked paid": "الفاتورة {num} عُلّمت مدفوعة",
  "Bill marked partially paid ({amount})":
    "عُلّمت الفاتورة مدفوعة جزئيًا ({amount})",
  "Bill reopened": "أُعيد فتح الفاتورة",
  "Failed to update bill": "فشل تحديث الفاتورة",
  "Loading client…": "جارٍ تحميل العميل…",
  "Client not found.": "لم يُعثر على العميل.",
  "Back to clients": "العودة إلى العملاء",
  "Settled {count} bill(s)": "تم تسوية {count} فاتورة",
  "Failed to settle": "فشلت التسوية",
  enabled: "مُفعّل",
  disabled: "مُعطّل",
  "{code} {state}": "{code} {state}",
  "{code} waived — excluded from billing": "{code} معفى — مستثنى من الفوترة",
  "{code} back on normal billing": "{code} عاد إلى الفوترة العادية",
  "Remove waiver from cable {code}": "إلغاء إعفاء الكابل {code}",
  "Waive cable {code} from billing": "إعفاء الكابل {code} من الفوترة",
  "Remove waiver from switch {code}": "إلغاء إعفاء المفتاح {code}",
  "Waive switch {code} from billing": "إعفاء المفتاح {code} من الفوترة",
  "Disable cable": "تعطيل الكابل",
  "Enable cable": "تفعيل الكابل",
  "Disable switch": "تعطيل المفتاح",
  "Enable switch": "تفعيل المفتاح",
  "Disable cable {code}": "تعطيل الكابل {code}",
  "Enable cable {code}": "تفعيل الكابل {code}",
  "Disable switch {code}": "تعطيل المفتاح {code}",
  "Enable switch {code}": "تفعيل المفتاح {code}",
  Cable: "الكابل",
  "Per kWh": "لكل ك.و.س",
  Fixed: "ثابت",
  "payment waived": "الدفع معفى",
  "Waiver removed — billing resumes": "أُلغي الإعفاء — استئناف الفوترة",
  "Client waived — no new bills will be generated":
    "العميل معفى — لن تُنشأ فواتير جديدة",
  "Remove waiver": "إلغاء الإعفاء",
  "Waive payments": "إعفاء الدفعات",
  Bldg: "بناء",
  "{count} TV cable(s)": "{count} كابل تلفاز",
  "{count} switch(es)": "{count} مفتاح",
  "{count} reading(s)": "{count} قراءة",
  "{count} bill(s)": "{count} فاتورة",
  "{count} reading(s) loaded": "تم تحميل {count} قراءة",
  "{count} active bill(s)": "{count} فاتورة نشطة",
  "{count} loaded": "{count} محمّلة",
  "Portal account": "حساب البوابة",
  Unnamed: "بدون اسم",
  "No portal account linked yet": "لا حساب بوابة مرتبط بعد",
  "Open charges": "مستحقات مفتوحة",
  Payments: "الدفعات",
  "All bills settled — nothing outstanding":
    "كل الفواتير مسوّاة — لا شيء مستحق",
  "Bill history unavailable": "سجل الفواتير غير متاح",
  "Bill history unavailable because it exceeds the safe read limit.":
    "سجل الفواتير غير متاح لأنه يتجاوز حد القراءة الآمن.",
  "Load all bill pages to calculate open charges.":
    "حمّل صفحات الفواتير كلها لحساب المستحقات المفتوحة.",
  "Bill payment summary unavailable; totals withheld.":
    "ملخص دفعات الفواتير غير متاح؛ تم إخفاء الإجماليات.",
  "Office settlement is limited to 1,000 bill records for one operation.":
    "تسوية المكتب محدودة بـ ١٬٠٠٠ سجل فاتورة لكل عملية.",
  "Loading bill history…": "جارٍ تحميل سجل الفواتير…",
  "{count} unpaid bill(s) accumulated": "{count} فاتورة غير مدفوعة متراكمة",
  "Settle previous & print{count}": "تسوية السابقة والطباعة{count}",
  "Map existing cable": "ربط كابل موجود",
  "Map existing Internet cable": "ربط كابل إنترنت موجود",
  "Map existing switch": "ربط مفتاح موجود",
  "{code} mapped to {name}": "تم ربط {code} بـ{name}",
  "Mapping failed": "فشل الربط",
  "Pick a {kind} currently linked to another client. Its ownership moves to {name}; future bills for it will be generated on this client.":
    "اختر {kind} مرتبطًا حاليًا بعميل آخر. تنتقل ملكيته إلى {name} وستصدر فواتيره المستقبلية على هذا العميل.",
  "Search {kind} code by prefix…": "ابحث ببداية رمز {kind}…",
  "No matching {kind} found for “{search}”.":
    "لم يُعثر على {kind} مطابق لـ«{search}».",
  "No {kind} found. Try searching by code to find more assets.":
    "لم يُعثر على {kind}. جرّب البحث بالرمز للعثور على أصول أخرى.",
  "another client": "عميل آخر",
  "Client history": "سجل العميل",
  "Pay bill": "دفع فاتورة",
  "Office adjustment. Records an office adjustment payment for any gap, recalculates the client's balance, and logs the change.":
    "تسوية مكتبية. تسجل دفعة تسوية مكتبية لأي فارق، وتعيد حساب رصيد العميل، وتسجل التغيير.",
  "{paid} approved, {due} due": "{paid} معتمد، {due} مستحق",
  "total, {paid} approved, {due} due": "الإجمالي، {paid} معتمد، {due} مستحق",
  "New status": "حالة جديدة",
  "Pay in full": "دفع كامل",
  "Reopen (undo payment)": "إعادة فتح (تراجع عن الدفع)",
  "Total collected so far": "إجمالي المحصّل حتى الآن",
  "Keep approved ({amount})": "إبقاء المعتمد ({amount})",
  "Remaining: {amount}": "المتبقي: {amount}",
  "Note (optional)": "ملاحظة (اختياري)",
  "{amount} is still uncollected — marking paid will record an office adjustment payment of the gap.":
    "{amount} لا تزال غير محصّلة — تعليمها مدفوعة سيسجل دفعة تسوية مكتبية بالفارق.",
  "Reopening rejects the office-created payments on this bill (office adjustments and office settlements) and sets it back to open. Real collector payments are kept.":
    "إعادة الفتح ترفض الدفعات المكتبية على هذه الفاتورة (التسويات المكتبية والتسويات) وتعيدها إلى مفتوحة. تبقى دفعات المحصلين الحقيقية.",
  "Applying…": "جارٍ التطبيق…",
  "Apply & show receipt": "تطبيق وعرض الإيصال",

  // ── Users ─────────────────────────────────────────────────────────────────
  "Only tenant admins can manage users.":
    "مديرو المؤسسات فقط يمكنهم إدارة المستخدمين.",
  Tenant: "المؤسسة",
  Role: "الدور",
  "Temp password": "كلمة مرور مؤقتة",
  Password: "كلمة المرور",
  Changed: "مُغيّرة",
  "Search name or phone…": "ابحث بالاسم أو الهاتف…",
  "No users in your tenant yet.": "لا مستخدمين في مؤسستك بعد.",
  "New tenant": "مؤسسة جديدة",
  "New tenant + admin": "مؤسسة جديدة + مدير",
  // ── Tenants console (platform admin only) ─────────────────────────────
  Tenants: "المؤسسات",
  "Only platform admins can manage tenants.":
    "مدير المنصة فقط يمكنه إدارة المؤسسات.",
  "All workspaces on this platform. Deleting a tenant permanently removes every client, bill, payment, account and file — there is no undo.":
    "كل مساحات العمل على هذه المنصة. حذف المؤسسة يزيل نهائيًا كل عميل وفاتورة ودفعة وحساب وملف — لا تراجع عنه.",
  "No tenants yet. Create one from the Users page.":
    "لا مؤسسات بعد. أنشئ واحدة من صفحة المستخدمين.",
  Archive: "أرشفة",
  Restore: "استعادة",
  Data: "البيانات",
  "Created {date}": "أُنشئت {date}",
  "Row counts across this tenant's data.": "عدد الصفوف في بيانات هذه المؤسسة.",
  "Delete tenant {name}?": "حذف مؤسسة {name}؟",
  "This permanently deletes all clients, bills, payments, readings, switches, cables, cabinets, tasks, expenses, uploads, staff accounts and their sign-ins. Archived data is deleted too. This cannot be undone.":
    "يحذف نهائيًا كل العملاء والفواتير والمدفوعات والقراءات والمفاتيح والكابلات والخزائن والمهام والمصاريف والرفعات وحسابات الموظفين وجلسات دخولهم. البيانات المؤرشفة تُحذف أيضًا. لا يمكن التراجع.",
  "Type the tenant name to confirm:": "اكتب اسم المؤسسة للتأكيد:",
  "Delete forever": "حذف نهائي",
  "Tenant {name} deleted ({count} rows removed)":
    "حُذفت مؤسسة {name} (تمت إزالة {count} صفًا)",
  "Deleting tenant data; {count} rows removed so far…":
    "جارٍ حذف بيانات المؤسسة؛ تمت إزالة {count} صف حتى الآن…",
  "Deletion is incomplete. {count} rows have been removed; confirm again to resume.":
    "الحذف غير مكتمل. تمت إزالة {count} صفًا؛ أكّد مرة أخرى للمتابعة.",
  "Tenant deletion did not finish. Some rows may already be removed; confirm again to resume. Removed data cannot be restored.":
    "لم يكتمل حذف المؤسسة. قد تكون بعض الصفوف أُزيلت؛ أكّد مرة أخرى للمتابعة. لا يمكن استعادة البيانات المحذوفة.",
  "Deletion in progress": "الحذف قيد التنفيذ",
  "Deletion locked": "الحذف مقفل",
  "Resume deletion": "استئناف الحذف",
  "Creates the workspace and its tenant admin account. The admin signs in with this phone + temp password.":
    "ينشئ مساحة العمل وحساب مدير المؤسسة. يدخل المدير بهذا الهاتف + كلمة المرور المؤقتة.",
  "Tenant name": "اسم المؤسسة",
  "Admin name": "اسم المدير",
  "Admin phone": "هاتف المدير",
  "min 8 chars": "8 أحرف على الأقل",
  Generate: "توليد",
  "Tenant created": "تم إنشاء المؤسسة",
  "Workspace {id} was created, but administrator creation was not confirmed. Check the user directory before retrying.":
    "تم إنشاء مساحة العمل {id}، لكن لم يتأكد إنشاء حساب المدير. تحقق من دليل المستخدمين قبل إعادة المحاولة.",
  "Workspace {id} and its administrator were created, but final setup did not finish. Check settings and active workspace before retrying.":
    "تم إنشاء مساحة العمل {id} ومديرها، لكن لم يكتمل الإعداد النهائي. تحقق من الإعدادات ومساحة العمل النشطة قبل إعادة المحاولة.",
  "Create tenant": "إنشاء المؤسسة",
  "New user": "مستخدم جديد",
  "Create user": "إنشاء مستخدم",
  "Create tenant users, including tenant admins, with a temporary password. Users change it at first login.":
    "أنشئ مستخدمي المؤسسة، بما في ذلك مديريها، بكلمة مرور مؤقتة. يغيّر المستخدم كلمة المرور عند أول دخول.",
  "They sign in with their phone number + the temporary password, then set a new one.":
    "يدخلون برقم هاتفهم + كلمة المرور المؤقتة، ثم يضعون كلمة مرور جديدة.",
  "Phone number": "رقم الهاتف",
  "Choose a tenant…": "اختر مؤسسة…",
  "User created — share {phone} / {password} securely":
    "تم إنشاء المستخدم — شارك {phone} / {password} بأمان",
  "Sets a new temporary password for {name}. They must change it at next login.":
    "يضع كلمة مرور مؤقتة جديدة لـ{name}. يجب أن يغيّرها عند الدخول القادم.",
  "New temporary password": "كلمة مرور مؤقتة جديدة",
  "Password reset": "أُعيد تعيين كلمة المرور",

  // ── Network ───────────────────────────────────────────────────────────────
  "Assign TV cables and electricity switches to clients. Prices fall back to tenant defaults.":
    "أسناد كابلات التلفاز ومفاتيح الكهرباء للعملاء. تعود الأسعار إلى الافتراضيات.",
  "{percent}% of official": "{percent}% من السعر الرسمي",
  official: "رسمي",
  Consumption: "استهلاك",
  "Remove waiver from cable": "إلغاء إعفاء الكابل",
  "Waive cable from billing": "إعفاء الكابل من الفوترة",
  "Remove waiver from switch": "إلغاء إعفاء المفتاح",
  "Waive switch from billing": "إعفاء المفتاح من الفوترة",
  "Delete switch (archives if it has readings)":
    "حذف المفتاح (يُؤرشف إن كانت له قراءات)",
  "Edit TV cable": "تعديل كابل التلفاز",
  "New TV cable": "كابل تلفاز جديد",
  "TV cabinet": "خزنة تلفاز",
  "Electricity cabinet": "خزنة كهرباء",
  "Select client…": "اختر عميلًا…",
  "Select cabinet…": "اختر خزنة…",
  "Search client…": "ابحث عن عميل…",
  "Price (blank = default {default})": "السعر (فارغ = الافتراضي {default})",
  "Price (USD; blank = default {default})": "السعر (دولار أمريكي؛ فارغ = الافتراضي {default})",
  "Rate used: 1 USD = {rate} LBP": "سعر الصرف المستخدم: 1 دولار أمريكي = {rate} ليرة لبنانية",
  "Monthly price override (USD)": "تجاوز السعر الشهري (دولار أمريكي)",
  "Fixed price per kWh (LBP)": "السعر الثابت لكل كيلوواط ساعة (ليرة لبنانية)",
  "Fixed price override (LBP)": "تجاوز السعر الثابت (ليرة لبنانية)",
  "Fixed price (LBP; blank = type default)": "السعر الثابت (ليرة لبنانية؛ فارغ = سعر النوع)",
  Pricing: "التسعير",
  "Official price": "السعر الرسمي",
  "Fixed override": "سعر ثابت",
  "% of official": "% من السعر الرسمي",
  "Percent of official": "نسبة من السعر الرسمي",
  "Percent must be a whole number": "النسبة يجب أن تكون رقمًا صحيحًا",
  "TV cable": "كابل تلفاز",
  switch: "مفتاح",
  cable: "كابل",
  "Create cable": "إنشاء الكابل",
  "New electricity switch": "مفتاح كهرباء جديد",
  "Switch code": "رمز المفتاح",
  "Fixed sum": "مبلغ ثابت",
  "By consumption": "حسب الاستهلاك",
  "Fixed price (blank = type default)": "سعر ثابت (فارغ = افتراضي النوع)",
  "Create switch": "إنشاء المفتاح",
  "Search cable, client, cabinet…": "ابحث بكابل أو عميل أو خزنة…",
  "Search switch, client, cabinet…": "ابحث بمفتاح أو عميل أو خزنة…",
  "No TV cables yet.": "لا كابلات تلفاز بعد.",
  "No Internet cables yet.": "لا كابلات إنترنت بعد.",
  "No switches yet.": "لا مفاتيح بعد.",
  "Manage client electricity switches, TV cables and Internet connections.":
    "إدارة مفاتيح الكهرباء وكابلات التلفاز واتصالات الإنترنت للعملاء.",
  "Internet cables": "كابلات الإنترنت",
  "Internet Cables": "كابلات الإنترنت",
  "Internet cable": "كابل إنترنت",
  "New Internet cable": "كابل إنترنت جديد",
  "Edit Internet cable": "تعديل كابل الإنترنت",
  "Create Internet cable": "إنشاء كابل إنترنت",
  "Internet cabinet": "خزنة إنترنت",
  "Internet cable created": "تم إنشاء كابل الإنترنت",
  "Internet cable history": "سجل كابل الإنترنت",
  "Internet cable {code}": "كابل الإنترنت {code}",
  "Assign an Internet connection and monthly plan to a client.":
    "إسناد اتصال إنترنت وباقة شهرية إلى عميل.",
  Plan: "الباقة",
  "New plan": "الباقة الجديدة",
  "Change plan": "تغيير الباقة",
  "Change Internet plan": "تغيير باقة الإنترنت",
  "Select plan…": "اختر باقة…",
  "Select a client, cabinet and plan": "اختر عميلًا وخزنة وباقة",
  "Save plan change": "حفظ تغيير الباقة",
  "Plan change scheduled": "تمت جدولة تغيير الباقة",
  "Scheduled plan changes": "تغييرات الباقة المجدولة",
  "Billing currency and exchange rate.": "عملة الفوترة وسعر الصرف.",
  "Default monthly fee for TV cables.":
    "الرسوم الشهرية الافتراضية لكابلات التلفاز.",
  "Internet plans": "باقات الإنترنت",
  "Create a new plan for a different price. Existing cables retain their assigned plan.":
    "أنشئ باقة جديدة لسعر مختلف. تحتفظ الكابلات الحالية بباقتها المحددة.",
  "Plan name": "اسم الباقة",
  "Included GB": "السعة المشمولة (GB)",
  "Monthly price": "السعر الشهري",
  "Monthly price ({currency})": "السعر الشهري ({currency})",
  "Plan currency": "عملة الخطة",
  "Add plan": "إضافة باقة",
  "Plan created": "تم إنشاء الباقة",
  "Unable to create plan": "تعذر إنشاء الباقة",
  "Unable to retire plan": "تعذر إيقاف الباقة",
  "Loading plans…": "جارٍ تحميل الباقات…",
  "No Internet plans.": "لا توجد باقات إنترنت.",
  "{price}/month": "{price}/شهر",
  Retired: "موقوفة",
  Retire: "إيقاف",
  "Effective billing month": "شهر الفوترة الفعلي",
  "Choose the first billing month for the new plan. Issued bills keep their saved charges.":
    "اختر أول شهر فوترة للباقة الجديدة. تحتفظ الفواتير الصادرة برسومها المحفوظة.",
  "Unable to change plan": "تعذر تغيير الباقة",
  "Unable to create cable": "تعذر إنشاء الكابل",
  "Activation date": "تاريخ التفعيل",
  "Fixed monthly fees include the activation day.":
    "تشمل الرسوم الشهرية الثابتة يوم التفعيل.",
  "Fixed monthly fees include the activation day. Leave blank for a full month.":
    "تشمل الرسوم الشهرية الثابتة يوم التفعيل. اتركه فارغًا لاحتساب شهر كامل.",
  "Every change recorded for this {kind}.": "كل تغيير مسجل لهذا {kind}.",
  Changes: "التغييرات",
  "Move {kind} {code}": "نقل {kind} {code}",
  "Choose the client who will be billed for this {kind}. Its cabinet stays the same.":
    "اختر العميل الذي سيُفوتر لهذا {kind}. تبقى خزنته كما هي.",
  "{code} moved to {name}": "{code} نُقل إلى {name}",

  // ── Readings / Worksheet ─────────────────────────────────────────────────
  "Record kWh per consumption switch. kWh = current − previous value.":
    "سجّل الك.و.س لكل مفتاح استهلاك. الك.و.س = الحالية − السابقة.",
  "Select switch…": "اختر مفتاحًا…",
  "Search switch or client…": "ابحث بمفتاح أو عميل…",
  Year: "السنة",
  Month: "الشهر",
  prev: "السابقة",
  "New current meter value": "قراءة العداد الجديدة",
  "kWh is recalculated automatically. Editing marks the reading as manual.":
    "يُعاد حساب الك.و.س تلقائيًا. التعديل يعني القراءة كيدوية.",
  "Not a whole number": "ليس رقمًا صحيحًا",
  "Failed to save {code}": "فشل حفظ {code}",
  "No pending edits": "لا تعديلات معلقة",
  "Saved {count} reading(s)": "تم حفظ {count} قراءة",
  "Could not export readings worksheet": "تعذّر تصدير ورقة القراءات",
  "No usable rows found — expected columns Switch + Current":
    "لا صفوف صالحة — يُتوقع عمودا Switch + Current",
  "Imported {count} reading(s)": "تم استيراد {count} قراءة",
  "{count} row(s) rejected: {details}": "رُفض {count} صف: {details}",
  "{count} skipped row(s) (empty or unparseable)":
    "تم تخطي {count} صف (فارغ أو غير قابل للتحليل)",
  "Import failed": "فشل الاستيراد",
  "Route sheet {month}/{year}": "ورقة المسار {month}/{year}",
  "Consumption switches only · type a value and press":
    "مفاتيح الاستهلاك فقط · اكتب قيمة واضغط",
  Enter: "Enter",
  "to move ·": "للتنقل ·",
  "saves all": "يحفظ الكل",
  "Switch or client…": "مفتاح أو عميل…",
  Import: "استيراد",
  "Importing…": "جارٍ الاستيراد…",
  "Blank sheet for the field": "ورقة فارغة للحقل",
  "Print blank": "طباعة فارغة",
  "Filled sheet with kWh": "ورقة معبأة مع الك.و.س",
  "Print filled": "طباعة معبأة",
  "Save every pending cell (Ctrl+S)": "حفظ كل الخلايا المعلقة (Ctrl+S)",
  "Loading worksheet…": "جارٍ تحميل ورقة العمل…",
  "No switches match the current filters.": "لا مفاتيح تطابق الفلاتر الحالية.",
  "values are matched by switch code": "تُطابق القيم برمز المفتاح",
  "The kWh column is recalculated automatically.":
    "يُعاد حساب عمود الك.و.س تلقائيًا.",

  // ── Bills ─────────────────────────────────────────────────────────────────
  "Cable bill": "فاتورة كابل",
  "Electricity bill": "فاتورة كهرباء",
  "Mixed bill": "فاتورة مختلطة",
  "{kind} bill": "فاتورة {kind}",
  Mixed: "مختلطة",
  Lines: "البنود",
  "Paid / Due": "المدفوع / المستحق",
  "No payments yet": "لا دفعات بعد",
  "updates live as payments are approved.": "تتحدث مباشرة عند اعتماد الدفعات.",
  "{count} overdue bill(s)": "{count} فاتورة متأخرة",
  "Generating…": "جارٍ الإنشاء…",
  "Bill generated": "تم إنشاء الفاتورة",
  "No new bill was generated": "لم يتم إنشاء فاتورة جديدة",
  "Rebuild unpaid bills of this month from current cables, switches, readings and prices":
    "إعادة بناء الفواتير غير المدفوعة لهذا الشهر من الكابلات والمفاتيح والقراءات والأسعار الحالية",
  "Regenerate month": "إعادة إنشاء الشهر",
  "Regenerate all bills for {period}?": "إعادة إنشاء كل فواتير {period}?",
  "Bills without payments are voided and recreated from the current cables, switches, readings and prices. Bills with approved payments are kept untouched. Voided bills remain in history. This cannot be undone in one click.":
    "تُلغى الفواتير بلا دفعات وتُعاد من الكابلات والمفاتيح والقراءات والأسعار الحالية. تبقى الفواتير بدفعات معتمدة كما هي. تبقى الملغاة في السجل. لا يمكن التراجع بنقرة واحدة.",
  Regenerate: "إعادة الإنشاء",
  "{count} of {total} bills have no government number yet (next: #{next}). New bills are numbered automatically.":
    "{count} من {total} فاتورة بلا رقم حكومي بعد (التالي: #{next}). تُرقَّم الفواتير الجديدة تلقائيًا.",
  "Historical bill numbering requires review because this tenant has more than 500 bills. New bills are numbered automatically.":
    "يتطلب ترقيم الفواتير التاريخية مراجعة لأن لدى هذه المؤسسة أكثر من 500 فاتورة. تُرقَّم الفواتير الجديدة تلقائيًا.",
  "Bill number history or counter is invalid. An administrator must review it before numbering can continue.":
    "سجل أرقام الفواتير أو العداد غير صالح. يجب أن يراجعه المسؤول قبل متابعة الترقيم.",
  "Assigned sequential numbers to {count} bill(s)":
    "تم إسناد أرقام متسلسلة إلى {count} فاتورة",
  "All bills already numbered": "كل الفواتير مرقّمة",
  "Failed to assign numbers": "فشل إسناد الأرقام",
  "Assigning…": "جارٍ الإسناد…",
  "Assign bill numbers": "إسناد أرقام الفواتير",
  "No bills in {period}. Bills exist for {count} other period(s):":
    "لا فواتير في {period}. توجد فواتير لـ{count} فترة أخرى:",
  "Overdue only": "المتأخرة فقط",
  "Approval": "الموافقة",
  "Awaiting approval": "بانتظار الموافقة",
  "Not collected": "غير مُحصّلة",
  "No bills for {period}.": "لا فواتير لـ{period}.",
  "No matching bills. Refine the client name or use their full code or phone number.":
    "لا توجد فواتير مطابقة. حسّن البحث بالاسم أو استخدم رمز العميل الكامل أو رقم هاتفه.",
  "Generate them from active clients' cables and switches.":
    "أنشئها من كابلات ومفاتيح العملاء النشطين.",
  "Bill detail": "تفاصيل الفاتورة",
  "Generated {created} bill(s){skipped}": "أُنشئت {created} فاتورة{skipped}",
  "Bill generation started": "بدأ إنشاء الفواتير",
  "Bill generation is already running": "إنشاء الفواتير جارٍ بالفعل",
  "Generating bills: {created} created; {skipped} existing skipped; {clients} clients checked.":
    "جارٍ إنشاء الفواتير: أُنشئت {created} فاتورة، وتُخطِّيَت {skipped} فاتورة موجودة، وتمت مراجعة {clients} عميلًا.",
  "Bill generation completed: {created} created; {skipped} existing skipped; {clients} clients checked.":
    "اكتمل إنشاء الفواتير: أُنشئت {created} فاتورة، وتُخطِّيَت {skipped} فاتورة موجودة، وتمت مراجعة {clients} عميلًا.",
  "Bill generation stopped safely. Review the tenant data, then retry.":
    "توقف إنشاء الفواتير بأمان. راجع بيانات المؤسسة ثم أعد المحاولة.",
  ", skipped {count} existing": "، تخطّى {count} موجودة",
  "Generation stopped after {batches} batch(es): {created} new, {skipped} skipped. Retry to continue. {error}":
    "توقف إنشاء الفواتير بعد {batches} دفعة: أُنشئت {created} وتُخطّي {skipped}. أعد المحاولة للمتابعة. {error}",
  "{count} regenerated": "أُعيد إنشاء {count}",
  "{count} old voided": "أُلغيت {count} قديمة",
  "{count} kept (paid)": "أُبقيت {count} (مدفوعة)",
  "{count} kept (collections recorded)": "أُبقيت {count} (توجد تحصيلات مسجلة)",
  "Void operation paused after {count} bills. Some may remain; check this period before retrying.":
    "توقف إلغاء الفواتير بعد إلغاء {count}. قد تبقى فواتير؛ راجع هذه الفترة قبل إعادة المحاولة.",
  "Billing year": "سنة الفوترة",
  "Enter a billing year from 1900 to 9999.": "أدخل سنة فوترة بين 1900 و9999.",
  "Regenerated {period}: {parts}": "أُعيد إنشاء {period}: {parts}",
  "nothing to do": "لا شيء للقيام",
  "Generation failed": "فشل الإنشاء",
  "Regeneration failed": "فشلت إعادة الإنشاء",
  "Bill deleted": "تم حذف الفاتورة",
  "Failed to delete bill": "فشل حذف الفاتورة",
  "Enter a valid amount (e.g. 12.50)": "أدخل مبلغًا صحيحًا (مثل 12.50)",
  "Amount must be greater than zero": "المبلغ يجب أن يكون أكبر من صفر",
  "Only {collectable} can be collected now — {pending} is awaiting approval":
    "يمكن تحصيل {collectable} فقط الآن — {pending} بانتظار الاعتماد",
  "Amount exceeds remaining due ({amount})":
    "المبلغ يتجاوز المستحق المتبقي ({amount})",
  "Collection recorded — pending admin approval":
    "سُجّل التحصيل — بانتظار اعتماد الإدارة",
  "Collection acknowledgement": "إشعار استلام التحصيل",
  "Print collection acknowledgement": "طباعة إشعار استلام التحصيل",
  "Bill changed or is no longer available. Reopen collection to continue.":
    "تغيرت الفاتورة أو لم تعد متاحة. أعد فتح التحصيل للمتابعة.",
  "Payment receipt": "إيصال دفعة",
  "Failed to record collection": "فشل تسجيل التحصيل",
  Subtotal: "المجموع الفرعي",
  "Based on {kwh} kWh consumption.": "بناءً على استهلاك {kwh} ك.و.س.",
  "Deleting removes the bill permanently — only possible while no payments were recorded.":
    "الحذف يزيل الفاتورة نهائيًا — ممكن فقط قبل تسجيل أي دفعات.",
  "Delete bill": "حذف الفاتورة",
  "Delete this bill?": "حذف هذه الفاتورة؟",
  "The bill for {client} ({period}, {amount}) will be removed permanently. If any payment was recorded, the server will refuse — void it instead.":
    "ستُزال فاتورة {client} ({period}، {amount}) نهائيًا. إن سُجّلت أي دفعة سيرفض الخادم — ألغِها بدلًا من ذلك.",
  "The bill for {client} ({period}, {amount}) will be removed permanently. A bill with any recorded collection must be retained.":
    "ستُزال فاتورة {client} ({period}، {amount}) نهائيًا. يجب الاحتفاظ بأي فاتورة لها تحصيل مسجل.",
  "Void this bill?": "إلغاء هذه الفاتورة؟",
  "Void the bill for {client} ({period}, {amount})? Bills with any recorded collection cannot be voided.":
    "هل تريد إلغاء فاتورة {client} ({period}، {amount})؟ لا يمكن إلغاء فاتورة لها أي تحصيل مسجل.",
  "Delete permanently": "حذف نهائي",
  "Record collection": "تسجيل تحصيل",
  "Partial payments are allowed — the bill stays open until fully covered. Goes to admin for approval.":
    "تُقبل الدفعات الجزئية — تبقى الفاتورة مفتوحة حتى تُغطى بالكامل. تُرفع للإدارة للاعتماد.",
  Collectable: "قابل للتحصيل",
  "{pending} already pending approval — collecting more than {collectable} will be rejected.":
    "{pending} معلّقة بالفعل — تحصيل أكثر من {collectable} سيرفض.",
  "Everything received on this bill is awaiting approval — nothing can be collected right now. Approve or reject the pending collections first (Collections page).":
    "كل ما استُلم على هذه الفاتورة بانتظار الاعتماد — لا يمكن التحصيل الآن. اعتمد أو ارفض التحصيلات المعلقة أولًا (صفحة التحصيلات).",
  "Amount received": "المبلغ المستلم",
  "Pay full remaining ({amount})": "دفع كل المتبقي ({amount})",
  "Print part-payment receipt": "طباعة إيصال الدفعة الجزئية",
  "Recording…": "جارٍ التسجيل…",
  "Office adjustment. Payments are reconciled automatically — the collected total lands exactly on the target you pick, real collector payments are kept, and the client's balance is recalculated.":
    "تسوية مكتبية. تُطابَق الدفعات تلقائيًا — يهبط المحصّل على الهدف الذي تختاره تمامًا، تبقى دفعات المحصلين الحقيقية، ويُعاد حساب رصيد العميل.",
  "Paid in full": "مدفوعة بالكامل",
  "Reopen (undo override)": "إعادة فتح (تراجع عن التسوية)",
  "{amount} is still uncollected — marking paid will record an office adjustment payment of that amount.":
    "{amount} لا تزال غير محصّلة — تعليمها مدفوعة سيسجل دفعة تسوية مكتبية بهذا المبلغ.",
  "Print receipt after applying": "طباعة الإيصال بعد التطبيق",
  "Enter a valid collected amount": "أدخل مبلغًا محصّلًا صحيحًا",
  "Bill marked paid": "عُلّمت الفاتورة مدفوعة",
  "Bill marked partially paid": "عُلّمت الفاتورة مدفوعة جزئيًا",
  "Override failed": "فشلت التسوية",
  Apply: "تطبيق",
  // ── Collections ───────────────────────────────────────────────────────────
  "Approved {approved} collection(s){rejected}":
    "تم اعتماد {approved} تحصيل{rejected}",
  ", {count} rejected (exceeded remaining due)":
    "، رُفض {count} (تجاوزت المستحق المتبقي)",
  "Review collected payments and approve them. Approved amounts reduce bill balances; fully covered bills are marked paid.":
    "راجع التحصيلات واعتمدها. تقلّل المبالغ المعتمدة أرصدة الفواتير، وتُعلّم الفواتير المغطاة بالكامل مدفوعة.",
  "Approve {count} filtered pending collection(s)?": "اعتماد {count} تحصيل معلّق ضمن التصفية؟",
  "Bulk approval failed": "فشلت الموافقة الجماعية",
  "Processed {approved} approved and {rejected} rejected collection(s) before an error: {error}. Refresh the list before retrying.":
    "تم اعتماد {approved} تحصيل ورفض {rejected} قبل حدوث خطأ: {error}. حدّث القائمة قبل إعادة المحاولة.",
  "Statement batch {page} of {pages}. Print each batch separately.":
    "دفعة الكشوف {page} من {pages}. اطبع كل دفعة على حدة.",
  "Delete {count} selected collection(s)?": "حذف {count} تحصيل محدد؟",
  "Only pending and rejected collections will be deleted. Approved collections remain in financial history. This cannot be undone.":
    "ستُحذف التحصيلات المعلّقة والمرفوضة فقط. تبقى التحصيلات المعتمدة في السجل المالي. لا يمكن التراجع عن هذا الإجراء.",
  "Approved collections cannot be deleted": "لا يمكن حذف التحصيلات المعتمدة",
  "Deleted {count} collection(s)": "تم حذف {count} تحصيل",
  "Deleted {count} collection(s) before an error: {error}":
    "تم حذف {count} تحصيل قبل حدوث خطأ: {error}",
  "Failed to delete collections": "فشل حذف التحصيلات",
  Bill: "الفاتورة",
  "View bill details": "عرض تفاصيل الفاتورة",
  "View bill details for {period}": "عرض تفاصيل فاتورة {period}",
  Review: "المراجعة",
  "Rejected by admin": "مرفوض من قبل الإدارة",
  "Approving…": "جارٍ الاعتماد…",
  "Approve all ({count})": "الموافقة على الكل ({count})",
  "Approve filtered ({count})": "الموافقة على المفلترة ({count})",
  "Approve loaded ({count})": "الموافقة على التحصيلات المحمّلة ({count})",
  "Approve selected ({count})": "الموافقة على المحددة ({count})",
  "Approve {count} selected collection(s)?": "الموافقة على {count} تحصيل محدد؟",
  "Approve {count} loaded pending collection(s)?":
    "الموافقة على {count} تحصيل معلّق محمّل؟",
  "Approve all pending collections?": "الموافقة على كل التحصيلات المعلقة؟",
  "{count} pending collection(s) will be approved and the covered bills marked paid. If any pending amount exceeds a bill's remaining due, those are rejected instead. This cannot be undone in one click.":
    "ستُعتمد {count} تحصيل معلق وتُعلّم الفواتير المغطاة مدفوعة. إن تجاوز أي مبلغ معلق المستحق المتبقي لفاتورة، تُرفض بدلاً من ذلك. لا يمكن التراجع بنقرة واحدة.",
  All: "الكل",
  "Collected total": "إجمالي المحصّل",
  Filtered: "مُصفّى",
  Loaded: "المحمّل",
  "All-time": "الإجمالي منذ البداية",
  "Bills this period": "فواتير هذه الفترة",
  "Billed this period": "المبالغ المفوترة لهذه الفترة",
  "Overdue bills · all periods": "الفواتير المتأخرة · جميع الفترات",
  "All-time collection totals exceed the safe history limit; filtered totals cover loaded records only.":
    "إجماليات التحصيل منذ البداية تتجاوز حد السجل الآمن؛ الإجماليات المصفّاة تشمل السجلات المحمّلة فقط.",
  "All-time collection totals exceed the safe history limit and are unavailable.":
    "إجماليات التحصيل منذ البداية تتجاوز حد السجل الآمن وغير متاحة.",
  "Loading collections…": "جارٍ تحميل التحصيلات…",
  "Load more collections": "تحميل المزيد من التحصيلات",
  "Load more bills": "تحميل المزيد من الفواتير",
  "Status, type, and overdue filters apply to loaded bills. Use Next to load more bills.":
    "تُطبّق مرشحات الحالة والنوع والتأخير على الفواتير المحمّلة. استخدم «التالي» لتحميل المزيد.",
  "Payment summary unavailable": "ملخص الدفعات غير متاح",
  "Overdue totals unavailable because this workspace exceeds the safe history-read limit.":
    "إجماليات المتأخرات غير متاحة لأن مساحة العمل تتجاوز حد قراءة السجل الآمن.",
  "The complete billing-period list exceeds the safe history-read limit. Choose a month and year above to open a period directly.":
    "تتجاوز قائمة فترات الفوترة الكاملة حد قراءة السجل الآمن. اختر الشهر والسنة أعلاه لفتح الفترة مباشرة.",
  "Payment totals are hidden for affected bills because their history exceeds the safe query limit. Financial actions are disabled for those bills.":
    "أُخفيت إجماليات الدفعات للفواتير المتأثرة لأن سجلها يتجاوز حد الاستعلام الآمن. الإجراءات المالية معطّلة لهذه الفواتير.",
  "No matching collections. Refine the client name or use their full code or phone number.":
    "لا توجد تحصيلات مطابقة. حسّن البحث بالاسم أو استخدم رمز العميل الكامل أو رقم هاتفه.",
  "Zone filtering, totals, and bulk actions cover loaded records. Use Next to include older collections.":
    "تشمل تصفية المنطقة والإجماليات والإجراءات المجمعة السجلات المحمّلة. استخدم «التالي» لتضمين التحصيلات الأقدم.",
  "Showing {count} loaded network assets; search and filters apply to loaded rows. Use Next to load more.":
    "يتم عرض {count} من أصول الشبكة المحمّلة؛ ينطبق البحث والتصفية على الصفوف المحمّلة. استخدم «التالي» لتحميل المزيد.",
  "Expenses by category (USD)": "المصروفات حسب الفئة (دولار أمريكي)",
  "No USD expenses recorded yet.": "لم تُسجّل مصروفات بالدولار الأمريكي بعد.",
  "Showing {count} loaded rows; use Next to see additional attached assets.":
    "يتم عرض {count} صفًا محمّلًا؛ استخدم «التالي» لرؤية المزيد من الأصول المرفقة.",
  "Showing {count} loaded tasks. Use Next to include older tasks and update the counts.":
    "يتم عرض {count} مهمة محمّلة. استخدم «التالي» لتضمين المهام الأقدم وتحديث الأعداد.",
  "Showing {loaded} of {total} tasks. Use Next to load older tasks.":
    "يتم عرض {loaded} من أصل {total} مهمة. استخدم «التالي» لتحميل المهام الأقدم.",
  "Showing {count} loaded tasks. Exact total is unavailable beyond the safe count limit.":
    "يتم عرض {count} مهمة محمّلة. العدد الدقيق غير متاح عند تجاوز حد العد الآمن.",
  "{count} loaded collection(s) awaiting your approval":
    "{count} تحصيل محمّل بانتظار موافقتك",
  "{count} collection(s) awaiting your approval":
    "{count} تحصيل بانتظار موافقتك",
  "No collections yet. Collectors can record payments from the Bills page.":
    "لا تحصيلات بعد. يمكن للمحصلين تسجيل الدفعات من صفحة الفواتير.",

  // ── Expenses ─────────────────────────────────────────────────────────────
  "Restored {count} default categories": "تم استعادة {count} فئة افتراضية",
  "Default categories are already in place": "الفئات الافتراضية موجودة بالفعل",
  "Restore failed": "فشلت الاستعادة",
  "Added {count} expense categories from the template":
    "تمت إضافة {count} فئة مصاريف من القالب",
  "Pick a category": "اختر فئة",
  "Attachment upload failed": "فشل رفع المرفق",
  "Expense updated": "تم تحديث المصروف",
  "Expense recorded": "تم تسجيل المصروف",
  "Failed to save expense": "فشل حفظ المصروف",
  "Failed to delete": "فشل الحذف",
  "Deleted {ok} expense(s){skipped}": "تم حذف {ok} مصروف{skipped}",
  " — {count} skipped (already removed or not permitted)":
    " — تم تخطي {count} (محذوف مسبقًا أو غير مسموح)",
  'Category "{name}" updated': "تم تحديث الفئة «{name}»",
  'Category "{name}" deleted': "تم حذف الفئة «{name}»",
  'Category "{name}" added': "تمت إضافة الفئة «{name}»",
  'Category "{name}" archived — history kept':
    "تمت أرشفة الفئة «{name}» — السجل محفوظ",
  "Failed to update category": "فشل تحديث الفئة",
  "Failed to add category": "فشلت إضافة الفئة",
  "Cannot delete — archive it instead?":
    "لا يمكن الحذف — أرشفتها بدلاً من ذلك؟",
  "Nothing to export in the current view": "لا شيء للتصدير في العرض الحالي",
  "Exported {count} expense(s)": "تم تصدير {count} مصروف",
  "View attachment": "عرض المرفق",
  "View details": "عرض التفاصيل",
  ID: "المعرّف",
  // ── AI provider settings (Gemini + OpenAI-compatible) ──────────────────
  "AI agent (meter photo reading + analyst)":
    "وكيل الذكاء الاصطناعي (قراءة صور العدادات + المحلل)",
  "Choose the AI provider and model that read your meter photos and power the analyst. Set your own API key below, or the platform key from the Keys panel is used.":
    "اختر مزوّد الذكاء الاصطناعي والنموذج الذي يقرأ صور عداداتك ويشغّل المحلل. ضع مفتاح API الخاص بك بالأسفل، وإلا يُستخدم مفتاح المنصة من لوحة المفاتيح.",
  Provider: "المزوّد",
  "Google Gemini": "جوجل Gemini",
  "OpenAI-compatible (OpenAI, Azure, OpenRouter…)":
    "متوافق مع OpenAI (OpenAI وAzure وOpenRouter…)",
  "Gemini uses a Google API key; OpenAI-compatible uses a key in the sk-… format and optionally a custom base URL.":
    "يستخدم Gemini مفتاح API من جوجل؛ أما المتوافق مع OpenAI فيستخدم مفتاحًا بصيغة sk-… وعنوان URL أساسي اختياري.",
  "OpenAI API key (optional)": "مفتاح OpenAI API (اختياري)",
  "No key saved — the platform OPENAI_API_KEY is used. Get a key at platform.openai.com/api-keys.":
    "لا مفتاح محفوظ — يُستخدم مفتاح OPENAI_API_KEY الخاص بالمنصة. احصل على مفتاح من platform.openai.com/api-keys.",
  "Base URL (optional)": "عنوان URL الأساسي (اختياري)",
  "Leave empty for the official API. Point to Azure, OpenRouter or a local gateway — anything speaking the OpenAI chat completions format.":
    "اتركه فارغًا للـ API الرسمي. وجّهه إلى Azure أو OpenRouter أو بوابة محلية — أي خدمة تتحدث بصيغة chat completions الخاصة بـ OpenAI.",
  "Any model name available on your endpoint, e.g. gpt-4o-mini (recommended default), gpt-4o or gpt-4.1-mini. Vision-capable models are required for meter photos.":
    "أي اسم نموذج متوفر لدى مزوّدك، مثل gpt-4o-mini (الافتراضي الموصى به) أو gpt-4o أو gpt-4.1-mini. قراءة صور العدادات تتطلب نماذج تدعم الرؤية.",
  "OpenAI API key not configured — set it in Settings → AI agent, or the platform Keys panel.":
    "مفتاح OpenAI API غير مضبوط — ضعه في الإعدادات ← وكيل الذكاء الاصطناعي، أو في لوحة مفاتيح المنصة.",
  "Operating costs of your distribution business — fuel, maintenance, replacements and more.":
    "التكاليف التشغيلية لعمل التوزيع — وقود، صيانة، بدائل وأكثر.",
  "Restore default categories": "استعادة الفئات الافتراضية",
  "Re-add the default categories removed earlier":
    "إعادة إضافة الفئات الافتراضية التي حذفت سابقا",
  "Put the default categories back": "إعادة الفئات الافتراضية",
  "Restoring…": "جارٍ الاستعادة…",
  "{count} entry(ies) in view": "{count} إدخال في العرض",
  "No expenses in the current view yet — adjust filters or add one.":
    "لا مصاريف في العرض الحالي بعد — عدّل الفلاتر أو أضف واحدًا.",
  "Top category": "أعلى فئة",
  "{count} entry(ies)": "{count} إدخال",
  "All years": "كل السنوات",
  "All months": "كل الأشهر",
  "All currencies": "كل العملات",
  "All statuses": "كل الحالات",
  "{count} selected": "تم تحديد {count}",
  "Delete {count} expense(s)?": "حذف {count} مصروف؟",
  "This permanently removes the selected expenses. It cannot be undone.":
    "هذا يزيل المصاريف المحددة نهائيًا. لا يمكن التراجع.",
  "Search description, category…": "ابحث بالوصف أو الفئة…",
  "Loaded {count} expenses. Filters, totals, selection, and CSV export cover loaded rows; load more to include older records.":
    "تم تحميل {count} مصروف. تشمل عوامل التصفية والإجماليات والتحديد وتصدير CSV الصفوف المحمّلة؛ حمّل المزيد لتضمين السجلات الأقدم.",
  "Load more expenses": "تحميل المزيد من المصروفات",
  "No expenses match this view.": "لا مصاريف تطابق هذا العرض.",
  "Edit expense": "تعديل المصروف",
  "Record an operating cost. Amounts are stored per currency.":
    "سجّل تكلفة تشغيلية. تُخزن المبالغ لكل عملة.",
  "Pick a category…": "اختر فئة…",
  "Search categories…": "ابحث في الفئات…",
  "e.g. Generator oil + filter change": "مثل زيت المولد + تغيير الفلتر",
  "Reference (receipt/invoice)": "المرجع (إيصال/فاتورة)",
  "Attachment (receipt/invoice file)": "المرفق (ملف إيصال/فاتورة)",
  "View current attachment": "عرض المرفق الحالي",
  "Attachment unavailable": "المرفق غير متاح",
  "Saving…": "جارٍ الحفظ…",
  "Expense categories": "فئات المصاريف",
  "Add your own categories or archive ones you don't use. Archived categories keep their history.":
    "أضف فئاتك أو أرشف ما لا تستخدمه. الفئات المؤرشفة تحتفظ بسجلها.",
  "Categories configured by your admins.": "فئات ضبطها مديروك.",
  "New category name…": "اسم فئة جديدة…",
  Add: "إضافة",
  "Editing “{name}”": "تحرير «{name}»",
  "Category name…": "اسم الفئة…",
  template: "قالب",
  "Edit category": "تعديل الفئة",
  "Delete category": "حذف الفئة",
  "Archive (keeps history)": "أرشفة (يحتفظ بالسجل)",
  "Archive category": "أرشفة الفئة",
  "Expense details": "تفاصيل المصروف",
  "Full record of this expense entry.": "السجل الكامل لهذا الإدخال.",
  "Recorded at": "وقت التسجيل",
  Attachment: "المرفق",
  "Open attached file": "فتح الملف المرفق",

  // ── History ──────────────────────────────────────────────────────────────
  "Deleted {count} history entry(ies)": "تم حذف {count} سجل",
  "Delete history": "حذف السجل",
  "Delete this history?": "حذف هذا السجل؟",
  "This permanently removes the visible history for this record. The action will be recorded.":
    "سيؤدي هذا إلى حذف السجل الظاهر لهذا العنصر نهائيًا، وسيتم تسجيل عملية الحذف.",
  "Delete history only (entity is kept)": "حذف السجل فقط (العنصر يبقى)",
  "Delete history only (switch is kept)": "حذف السجل فقط (المفتاح يبقى)",
  "Only JPEG, PNG, and WebP images are allowed":
    "يُسمح فقط بصور JPEG وPNG وWebP",
  "Enter a valid price with up to two decimal places":
    "أدخل سعرًا صالحًا مع خانتين عشريتين كحد أقصى",
  "A fixed price is required": "السعر الثابت مطلوب",
  "Percent must be a whole number between 1 and 1000":
    "يجب أن تكون النسبة عددًا صحيحًا بين 1 و1000",
  "Switch type settings are still loading":
    "لا تزال إعدادات أنواع المفاتيح قيد التحميل",
  "Configure switch types in Settings → Electricity first":
    "اضبط أنواع المفاتيح أولًا من الإعدادات ← الكهرباء",
  "Select switch type…": "اختر نوع المفتاح…",
  "Loading items…": "جارٍ تحميل العناصر…",
  "Remove switch {code}?": "إزالة المفتاح {code}؟",
  "Switches with meter readings are archived to preserve billing history.":
    "تُؤرشف المفاتيح التي لها قراءات عداد للحفاظ على سجل الفوترة.",
  "Remove switch": "إزالة المفتاح",
  "Delete the history of {code}?": "حذف سجل {code}؟",
  "This permanently removes this switch's past history. The removal itself will be recorded.":
    "سيؤدي هذا إلى حذف سجل المفتاح السابق نهائيًا، وسيتم تسجيل عملية الحذف.",
  "Type a question first": "اكتب سؤالًا أولًا",
  "Retry this analysis": "إعادة تحليل",
  "Clear the ENTIRE analysis history for this workspace? This cannot be undone.":
    "مسح كامل سجل التحليلات لهذه المساحة؟ لا يمكن التراجع.",
  "Some history remains. Clear again to continue.":
    "لا يزال هناك جزء من السجل. أعد المسح للمتابعة.",
  "History partially cleared. Clear again to continue.":
    "تم مسح جزء من السجل. أعد المسح للمتابعة.",
  "An analysis is already running — wait for it to finish before submitting another.":
    "هناك تحليل قيد التنفيذ — انتظر انتهاءه قبل إرسال آخر.",
  "This analysis was interrupted and did not finish — press retry to run it again.":
    "توقّف هذا التحليل ولم يكتمل — اضغط إعادة المحاولة.",
  "Collecting data and generating the answer…": "جمع البيانات وتوليد الإجابة…",
  "Use suggested question: {label}": "استخدم السؤال المقترح: {label}",
  "Run analysis now": "تشغيل التحليل الآن",
  "Run now": "تشغيل الآن",
  "Clear all analysis history": "مسح كل سجل التحليلات",
  Types: "الأنواع",
  "Delete ALL history entries for this entity? The entity itself is kept.":
    "حذف جميع سجلات هذا العنصر؟ العنصر نفسه يبقى.",
  "Delete the history of {code}? The switch itself is kept.":
    "حذف سجل {code}؟ المفتاح نفسه يبقى.",
  "Delete history of switch {code}": "حذف سجل المفتاح {code}",
  "Price must be a non-negative number": "يجب أن يكون السعر رقمًا غير سالب",
  "Percent must be a number greater than 0":
    "يجب أن تكون النسبة رقمًا أكبر من 0",
  "Switch type is required": "نوع المفتاح مطلوب",
  "Delete {count} history entry(ies)?": "حذف {count} سجل؟",
  "This permanently removes the selected records from the history. It cannot be undone.":
    "هذا يزيل السجلات المحددة من السجل نهائيًا. لا يمكن التراجع.",
  "Filter by change type": "تصفية حسب نوع التغيير",
  "Every change to the price per kWh, the USD → LBP rate, the TVA value and the fixed cost per switch — who changed it and when.":
    "كل تغيير في سعر الك.و.س، سعر الدولار مقابل الليرة، قيمة الضريبة، والتكلفة الثابتة لكل مفتاح — من غيّرها ومتى.",
  "Every change to billing prices and switch fixed-cost catalogs — who changed them and when.":
    "كل تغيير في أسعار الفوترة وتكاليف المفاتيح الثابتة — من غيّرها ومتى.",
  "Clear the entire price-change history?": "مسح سجل تغييرات الأسعار بالكامل؟",
  "Clear ALL history?": "مسح كل السجل؟",
  "This permanently removes every price-change record ({count} shown). It cannot be undone.":
    "هذا يزيل كل سجلات تغيير الأسعار ({count} معروضة) نهائيًا. لا يمكن التراجع.",
  "This permanently removes every history record — price changes, task events, client updates and all other activity. It cannot be undone.":
    "هذا يزيل كل سجلات السجل نهائيًا — تغييرات الأسعار، أحداث المهام، تحديثات العملاء وكل النشاط الآخر. لا يمكن التراجع.",
  "Loading history…": "جارٍ تحميل السجل…",
  "Search changes…": "ابحث في التغييرات…",
  "No price changes recorded yet — saving a new billing price or switch catalog will show up here.":
    "لا تغييرات أسعار مسجلة بعد — حفظ سعر فوترة جديد أو قائمة مفاتيح جديدة سيظهر هنا.",
  "Default cable price": "السعر الافتراضي للكابل",
  "Switch types and fixed prices": "أنواع المفاتيح وأسعارها الثابتة",
  system: "النظام",

  // ── Settings ──────────────────────────────────────────────────────────────
  "Could not save zones": "تعذر حفظ المناطق",
  'Zone "{name}" already exists': "المنطقة «{name}» موجودة بالفعل",
  'Zone "{name}" saved': "تم حفظ المنطقة «{name}»",
  'Zone "{name}" removed': "تم حذف المنطقة «{name}»",
  "Fixed cost per switch must be zero or more":
    "التكلفة الثابتة لكل مفتاح يجب أن تكون صفرًا أو أكثر",
  "USD → LBP rate must be a positive number":
    "سعر الدولار مقابل الليرة يجب أن يكون رقمًا موجبًا",
  "TVA rate must be between 0 and 100": "نسبة الضريبة يجب أن تكون بين 0 و100",
  "No workspace selected. Use the Workspace switcher in the header (or create a tenant from Users & Tenants) to manage its settings.":
    "لم تُحدد مساحة عمل. استخدم مبدّل مساحات العمل في الترويسة (أو أنشئ مؤسسة من المستخدمين والمؤسسات) لإدارة إعداداتها.",
  "Fees, currency and station status for your utility.":
    "الرسوم والعملة وحالة المحطة لمنشأتك.",
  "Currency and default cable TV fee.": "العملة ورسوم كابل التلفاز الافتراضية.",
  "Per cable per month; override per cable on the Network page.":
    "لكل كابل شهريًا؛ تجاوزها لكل كابل من صفحة الشبكة.",
  "e.g. 89000": "مثل 89000",
  "How many LBP one US dollar buys — used for currency reference. Leave empty if not used.":
    "كم تشتري الليرة من دولار واحد — للمرجعية فقط. اتركه فارغًا إن لم تستخدمه.",
  "Off by default. When enabled, a VAT line is added to every new bill at the given rate. Tenants that don't charge TVA leave it off and no TVA ever appears on their bills.":
    "معطلة افتراضيًا. عند التفعيل يُضاف سطر ضريبة لكل فاتورة جديدة بالنسبة المعطاة. من لا يفرض الضريبة يتركها معطلة ولا تظهر أبدًا على فواتيره.",
  "Applies to bills generated after saving — existing bills keep their original amounts.":
    "تنطبق على الفواتير المنشأة بعد الحفظ — الفواتير الحالية تبقى بمبالغها الأصلية.",
  "Whole or decimal percent between 0 and 100, e.g. 10 or 10.5.":
    "نسبة صحيحة أو عشرية بين 0 و100، مثل 10 أو 10.5.",
  "e.g. 10": "مثل 10",
  "Consumption rate and the fixed cost charged per electricity switch.":
    "سعر الاستهلاك والتكلفة الثابتة المفروضة لكل مفتاح كهرباء.",
  "Can vary each month — update before billing.":
    "قد تتغير شهريًا — حدّثها قبل الفوترة.",
  "Added to the bill once for every active switch — on top of the switch's own fee or consumption. 0 disables it.":
    "تُضاف للفاتورة مرة واحدة عن كل مفتاح نشط — فوق رسم المفتاح أو استهلاكه. 0 تعطلها.",
  "Days until an unpaid bill becomes overdue (drives the red Overdue badge).":
    "الأيام حتى تصبح الفاتورة غير المدفوعة متأخرة (تُشغل شارة المتأخرة الحمراء).",
  Operational: "تعمل",
  Maintenance: "صيانة",
  Offline: "متوقفة",
  "Shown to customers in realtime.": "تُعرض للعملاء مباشرة.",
  "Predefined zones for cabinets — used by the cabinet form dropdown, the network map filters, and staff assignment.":
    "مناطق معرفة للخزائن — تستخدم في قائمة نموذج الخزنة وفلاتر خريطة الشبكة وإسناد الموظفين.",
  "No zones defined yet. Add your first zone below.":
    "لا مناطق بعد. أضف أول منطقة بالأسفل.",
  "Remove {name}": "حذف {name}",
  "e.g. Zone A — North": "مثل المنطقة أ — الشمال",
  "Zones are saved automatically. Cabinets keep their zone even if it is later removed from this list.":
    "تُحفظ المناطق تلقائيًا. تحتفظ الخزائن بمنطقتها حتى لو حذفت من هذه القائمة لاحقًا.",
  "Assign a collector (records payments) and a field operator (maintenance and readings) to each zone. Staff assignments are saved immediately — no need to press Save settings.":
    "أسند محصلًا (يسجل الدفعات) وموظف ميداني (صيانة وقراءات) لكل منطقة. تُحفظ الإسنادات فورًا — لا حاجة للضغط على حفظ الإعدادات.",
  "Staff assigned to {zone}": "أُسند موظف إلى {zone}",
  "Assign failed": "فشل الإسناد",
  "Removed from {zone}": "أُزيل من {zone}",
  "Remove failed": "فشل الحذف",
  "Choose the Gemini model that reads your meter photos and add custom instructions for your cabinets. Set your own API key below, or the platform key from the Keys panel is used.":
    "اختر نموذج Gemini الذي يقرأ صور عداداتك وأضف تعليمات مخصصة لخزائنك. ضع مفتاحك الخاص بالأسفل، أو يُستخدم مفتاح المنصة.",
  "•••••••• (saved) — paste a new key to replace":
    "•••••••• (محفوظ) — الصق مفتاحًا جديدًا للاستبدال",
  "Will remove on save — undo?": "سيُحذف عند الحفظ — تراجع؟",
  "Remove saved key": "حذف المفتاح المحفوظ",
  "A key is saved for your utility. It is used before the platform key and never shown again.":
    "مفتاح محفوظ لمنشأتك. يُستخدم قبل مفتاح المنصة ولن يُعرض مرة أخرى.",
  "No key saved — the platform GEMINI_API_KEY is used. Get a key at aistudio.google.com/apikey.":
    "لا مفتاح محفوظ — يُستخدم مفتاح المنصة. احصل على مفتاح من aistudio.google.com/apikey.",
  "Stored per-tenant, write-only (never returned to the browser).":
    "يُخزن لكل مؤسسة، للكتابة فقط (لا يعود للمتصفح أبدًا).",
  "Any Gemini model name, e.g. gemini-flash-latest (recommended), gemini-flash-lite-latest or gemini-3.8-flash. Flash models are fastest and cheapest; Pro is most accurate for hard-to-read meters.":
    "أي اسم نموذج Gemini، مثل gemini-flash-latest (موصى به) أو gemini-flash-lite-latest أو gemini-3.8-flash. نماذج Flash أسرع وأرخص؛ Pro أدق للعدادات الصعبة.",
  'e.g. Meters are labelled with stickers like "A1" below each dial. Ignore disconnected wires.':
    "مثل: العدادات موسومة بملصقات مثل «A1» أسفل كل قرص. تجاهل الأسلاك غير الموصولة.",
  "{count}/1000 characters — appended to the vision prompt for your tenant only.":
    "{count}/1000 حرفًا — تُضاف إلى توجيه الرؤية لمؤسستك فقط.",
  "Send bill reminders over WhatsApp from your own Meta WhatsApp Business account. Saved credentials apply to every send by your staff; without them the platform keys are used, and without platform keys sends are simulated (logged, no real traffic).":
    "أرسل تذكيرات الفواتير عبر واتساب من حسابك في واتساب بزنس. تنطبق بيانات الاعتماد المحفوظة على كل إرسال من موظفيك؛ بدونها تُستخدم مفاتيح المنصة، وبدون مفاتيح المنصة يكون الإرسال محاكى (سجلي، بلا مرور حقيقي).",
  "•••• (saved) — paste a new ID to replace":
    "•••• (محفوظ) — الصق معرفًا جديدًا للاستبدال",
  "The numeric ID from your Meta business (WhatsApp → API Setup).":
    "المعرف الرقمي من حساب Meta الخاص بك (واتساب ← إعداد API).",
  "•••••••• (saved) — paste a new token to replace":
    "•••••••• (محفوظ) — الصق رمزًا جديدًا للاستبدال",
  "EAA… (permanent token)": "EAA… (رمز دائم)",
  "A permanent token from your WhatsApp Business account (starts with EAA).":
    "رمز دائم من حساب واتساب بزنس (يبدأ بـ EAA).",
  "+1 415 523 8886 (saved)": "+1 415 523 8886 (محفوظ)",
  "Your WhatsApp business number in international format, e.g. +14155238886.":
    "رقم واتساب بزنس بصيغة دولية، مثل +14155238886.",
  "Remove saved credentials": "حذف بيانات الاعتماد المحفوظة",
  "Saved credentials will be removed when you save — sends fall back to the platform keys.":
    "ستُحذف بيانات الاعتماد المحفوظة عند الحفظ — يعود الإرسال إلى مفاتيح المنصة.",
  "Credentials are saved for your utility. They are used before the platform keys and never shown again.":
    "بيانات الاعتماد محفوظة لمنشأتك. تُستخدم قبل مفاتيح المنصة ولن تُعرض مرة أخرى.",
  "No credentials saved — the platform WHATSAPP_* keys are used (sends are simulated if none).":
    "لا بيانات اعتماد محفوظة — تُستخدم مفاتيح المنصة WHATSAPP_* (يكون الإرسال محاكى إن لم توجد).",
  "Pick the color theme for your utility's workspace. Everyone on the team sees the same theme; it applies after you save.":
    "اختر سمة الألوان لمساحة عمل منشأتك. يرى الفريق كله السمة نفسها؛ تُطبق بعد الحفظ.",
  "No staff assigned": "لا موظفين مسندين",
  "{count} assigned": "{count} مسندين",
  "Choose staff member…": "اختر موظفًا…",
  "No available staff with this role — add one in Users.":
    "لا موظفين متاحين بهذا الدور — أضف واحدًا من المستخدمين.",
  "Everyone is already assigned to this zone.":
    "الجميع مسندون لهذه المنطقة بالفعل.",
  "Filter staff by role": "تصفية الموظفين حسب الدور",
  "Role: all": "الدور: الكل",
  "Tenant admin": "مدير المؤسسة",
  "Office operator": "موظف مكتب",
  "Platform admin": "مدير المنصة",
  "Records payments from clients in this zone":
    "يسجل دفعات العملاء في هذه المنطقة",
  "Maintenance and meter readings in this zone":
    "الصيانة وقراءات العدادات في هذه المنطقة",
  Assign: "إسناد",
  "Remove {name} from {zone}": "إزالة {name} من {zone}",

  // ── Landing ───────────────────────────────────────────────────────────────
  "Open workspace": "افتح مساحة العمل",
  "Go to portal": "اذهب إلى البوابة",
  Features: "الميزات",
  Roles: "الأدوار",
  "How it works": "كيف يعمل",
  "Get started": "ابدأ الآن",
  "Cable TV + Electricity, unified": "كابل تلفاز + كهرباء، في منصة واحدة",
  "Run your entire utility —": "أدر منشأتك بالكامل —",
  "from cabinet to bill.": "من الخزنة إلى الفاتورة.",
  "Volta manages cable TV distribution and electricity networks: cabinets, clients, cables, switches, meter readings, bills, and collections — with realtime updates and full multi-tenant roles.":
    "يدير Volta توزيع كابل التلفاز وشبكات الكهرباء: الخزائن والعملاء والكابلات والمفاتيح وقراءات العدادات والفواتير والتحصيلات — بتحديثات مباشرة وأدوار متعددة المؤسسات.",
  "Start managing": "ابدأ الإدارة",
  "Phone/password sign-in · No credit card · Free to start":
    "دخول برقم الهاتف وكلمة المرور · بلا بطاقة ائتمان · مجاني للبدء",
  "users supported": "مستخدم مدعوم",
  "dual currency": "عملتان",
  "fine-grained access": "وصول دقيق",
  "bill & payment sync": "مزامنة الفواتير والدفعات",
  "Everything a distribution utility needs": "كل ما تحتاجه منشأة توزيع",
  "Version 1 focuses on what matters: the network, the customers, and the money.":
    "الإصدار الأول يركز على المهم: الشبكة، العملاء، والأموال.",
  "Cable TV distribution": "توزيع كابل التلفاز",
  "Cabinets, clients, and every TV cable in one registry — with per-cable pricing that can override the house rate.":
    "الخزائن والعملاء وكل كابل تلفاز في سجل واحد — مع تسعير لكل كابل يمكنه تجاوز السعر العام.",
  "Electricity management": "إدارة الكهرباء",
  "Switches by type (5A → triphase), fixed or consumption billing, and monthly kWh readings per switch.":
    "مفاتيح حسب النوع (5A ← ثلاثي الطور)، فوترة ثابتة أو بالاستهلاك، وقراءات ك.و.س شهرية لكل مفتاح.",
  "Billing & collections": "الفوترة والتحصيل",
  "One click generates every bill for the month. Collectors record payments; admins approve and reconcile.":
    "نقرة واحدة تنشئ كل فواتير الشهر. المحصلون يسجلون الدفعات؛ المديرون يعتمدون ويطابقون.",
  "Six roles, one platform": "ستة أدوار، منصة واحدة",
  "Platform admin, tenant admin, office operator, field operator, collector, and customer portals — scoped automatically.":
    "مدير منصة، مدير مؤسسة، موظف مكتب، موظف ميداني، محصل، وبوابات عملاء — نطاقها تلقائي.",
  "Realtime by default": "مباشر افتراضيًا",
  "Bills, approvals, and station status update live across every open dashboard — no refresh needed.":
    "الفواتير والاعتمادات وحالة المحطة تتحدث مباشرة عبر كل اللوحات المفتوحة — بلا تحديث.",
  "USD & LBP": "دولار وليرة",
  "Bill in either currency with tenant-level fees and a settings page your finance team will actually enjoy.":
    "فوترة بأي عملة مع رسوم لكل مؤسسة وصفحة إعدادات سيعشقها فريقك المالي.",
  "Built for the whole team": "مصمم للفريق كله",
  "Each role gets exactly the tools they need — nothing more, nothing less.":
    "كل دور يحصل على أدواته التي يحتاجها بالضبط — لا أكثر ولا أقل.",
  "Add & manage client accounts": "إضافة وإدارة حسابات العملاء",
  "Record monthly kWh readings": "تسجيل قراءات الك.و.س الشهرية",
  "Collect payments in the field": "تحصيل المدفوعات في الميدان",
  "Approve collections & set fees": "اعتماد التحصيلات وضبط الرسوم",
  "From meter to money in four steps": "من العداد إلى المال في أربع خطوات",
  "Register the network": "سجّل الشبكة",
  "Add cabinets with code, location and GPS; attach clients.":
    "أضف خزائن برمز وموقع وإحداثيات؛ اربط العملاء.",
  "Connect services": "اربط الخدمات",
  "Assign TV cables and electricity switches per client.":
    "أسنّد كابلات التلفاز ومفاتيح الكهرباء لكل عميل.",
  "Read & generate": "اقرأ وأنشئ",
  "Field operators record kWh; one click bills everyone.":
    "الموظفون الميدانيون يسجلون الك.و.س؛ نقرة واحدة تفوتر الجميع.",
  "Collect & approve": "احصّل واعتمد",
  "Collectors gather payments; admins approve them live.":
    "المحصلون يجمعون الدفعات؛ المديرون يعتمدونها مباشرة.",
  "Ready to electrify your operations?": "جاهز لكهربة عملياتك؟",
  "Set up your utility in minutes — clients, cables, switches, bills.":
    "جهّز منشأتك في دقائق — عملاء، كابلات، مفاتيح، فواتير.",
  "Create your workspace": "أنشئ مساحة عملك",
  "Utility management": "إدارة المرافق",
  "Cable TV · Electricity · Billing": "كابل تلفاز · كهرباء · فوترة",

  // ── Auth / errors ─────────────────────────────────────────────────────────
  "Sign in to Volta": "سجّل الدخول إلى Volta",
  "Use your phone number and password": "استخدم رقم هاتفك وكلمة المرور",
  "Sign-in failed. Please try again.": "فشل تسجيل الدخول. حاول مجددًا.",
  "New passwords do not match": "كلمتا المرور الجديدتان غير متطابقتين",
  "Password updated": "تم تحديث كلمة المرور",
  "Failed to change password": "فشل تغيير كلمة المرور",
  "Set a new password": "ضع كلمة مرور جديدة",
  "You signed in with a temporary password. Choose a new one to continue.":
    "دخلت بكلمة مرور مؤقتة. اختر واحدة جديدة للمتابعة.",
  "Current (temporary) password": "كلمة المرور الحالية (المؤقتة)",
  "New password": "كلمة مرور جديدة",
  "At least 8 characters": "8 أحرف على الأقل",
  "Confirm new password": "تأكيد كلمة المرور الجديدة",
  "Save & continue": "حفظ ومتابعة",
  "Cancel and sign out": "إلغاء وتسجيل الخروج",
  "Signing in…": "جارٍ تسجيل الدخول…",

  // ── Misc pages ────────────────────────────────────────────────────────────
  "Access denied": "تم رفض الوصول",
  "Your role doesn't have permission to view this page.":
    "دورك لا يملك صلاحية عرض هذه الصفحة.",
  "Back to overview": "العودة إلى النظرة العامة",
  "Page Not Found": "الصفحة غير موجودة",

  Back: "رجوع",
  "Preparing receipts…": "جارٍ تجهيز الإيصالات…",
  "Preparing bill statements…": "جارٍ تجهيز كشوف الفواتير…",
  "No bill statements to show — the bills may be unavailable.":
    "لا كشوف فواتير للعرض — قد تكون الفواتير غير متاحة.",
  "Bill statements": "كشوف الفواتير",
  "Preview below, then print — you'll stay on this page.":
    "عاين أدناه ثم اطبع؛ ستبقى في هذه الصفحة.",
  "Preparing statement…": "جارٍ تجهيز الكشف…",
  "No statement to show — the bill may be unavailable.":
    "لا كشف للعرض — قد تكون الفاتورة غير متاحة.",
  "{count} statement(s) ready": "{count} كشف جاهز للطباعة",
  "No receipts to show — the bills may have been voided or are unavailable.":
    "لا إيصالات للعرض — ربما أُلغيت الفواتير أو أنها غير متاحة.",
  "AI meter readings": "قراءات العدادات بالذكاء الاصطناعي",
  "Photograph a cabinet, tag the month — the AI reads every switch's meter value and inserts the readings automatically (one photo per minute is processed).":
    "صوّر خزنة وحدّد الشهر — يقرأ الذكاء الاصطناعي قيمة عداد كل مفتاح ويدخل القراءات تلقائيًا (تُعالج صورة واحدة كل دقيقة).",
  "Process now": "معالجة الآن",
  "Upload meter photo": "رفع صورة العداد",
  "Upload cabinet photo": "رفع صورة الخزنة",
  "Cabinet (electricity)": "الخزنة (كهرباء)",
  "Photo (JPG/PNG, ≤ 15 MB)": "الصورة (JPG/PNG، ≤ 15 ميغابايت)",
  "Upload & tag": "رفع ووسم",
  "Loading uploads…": "جارٍ تحميل الرفع…",
  "Search cabinet, status…": "ابحث بخزنة أو حالة…",
  "No meter photos yet — upload the first one above":
    "لا صور عدادات بعد — ارفع الأولى من الأعلى",
  "Pick a photo and a cabinet first": "اختر صورة وخزنة أولًا",
  "Image must be under 15 MB": "يجب أن تكون الصورة أقل من 15 ميغابايت",
  "Image upload failed": "فشل رفع الصورة",
  "Photo uploaded — the AI will extract readings within a minute":
    "رُفعت الصورة — سيستخرج الذكاء الاصطناعي القراءات خلال دقيقة",
  "Photo uploaded — AI suggestions will be ready for review shortly":
    "رُفعت الصورة — ستكون اقتراحات الذكاء الاصطناعي جاهزة للمراجعة قريبًا",
  "Photograph a cabinet and tag the month. AI readings remain suggestions until an authorized operator reviews them.":
    "صوّر الخزانة وحدد الشهر. تبقى قراءات الذكاء الاصطناعي اقتراحات حتى يراجعها مشغّل مخوّل.",
  "AI meter proposal approved; reading recorded":
    "تم اعتماد اقتراح قراءة العداد وتسجيل القراءة",
  "AI meter proposal rejected": "تم رفض اقتراح قراءة العداد",
  "Could not review AI reading": "تعذرت مراجعة قراءة الذكاء الاصطناعي",
  "Upload response was invalid": "استجابة رفع الملف غير صالحة",
  "Readings approved": "القراءات المعتمدة",
  "AI proposals": "اقتراحات الذكاء الاصطناعي",
  "Also delete the {count} approved reading(s) from this photo":
    "احذف أيضًا القراءات المعتمدة ({count}) من هذه الصورة",
  "Also delete approved readings from these photos":
    "احذف أيضًا القراءات المعتمدة من هذه الصور",
  "Cable code is required": "رمز الكابل مطلوب",
  "Select a switch type first": "اختر نوع المفتاح أولًا",
  "Switch {code} updated": "تم تحديث المفتاح {code}",
  "Failed to save switch": "فشل حفظ المفتاح",
  "Change the billing configuration, wiring or status of this switch.":
    "غيّر إعداد الفوترة أو التوصيل أو حالة هذا المفتاح.",
  "Delete photo": "حذف الصورة",
  "Delete this meter photo?": "حذف صورة العداد هذه؟",
  "The stored photo and its record are permanently removed. It cannot be undone.":
    "سيُحذف ملف الصورة وسجلها نهائيًا. لا يمكن التراجع.",
  "The stored photos and their records are permanently removed. It cannot be undone.":
    "ستُحذف ملفات الصور وسجلاتها نهائيًا. لا يمكن التراجع.",
  "Also delete the {count} reading(s) the AI inserted from this photo":
    "احذف أيضًا القراءات التي ({count}) أدخلها الذكاء الاصطناعي من هذه الصورة",
  "Also delete the AI-inserted readings from these photos":
    "احذف أيضًا القراءات التي أدخلها الذكاء الاصطناعي من هذه الصور",
  "Photo deleted": "حُذفت الصورة",
  " — {count} reading(s) removed": " — حُذفت {count} قراءة",
  "{count} deleted": "حُذف {count}",
  "{count} skipped (processing or already removed)":
    "تم تخطي {count} (قيد المعالجة أو محذوف مسبقًا)",
  "{count} reading(s) removed": "حُذفت {count} قراءة",
  "Upload failed": "فشل الرفع",
  "Processing triggered": "بدأت المعالجة",
  "Processing failed": "فشلت المعالجة",
  "Tagged period": "الفترة الموسومة",
  Photo: "الصورة",
  "View reading photo": "عرض صورة القراءة",
  "AI meter reading source photo":
    "الصورة المصدر لقراءة العداد بالذكاء الاصطناعي",
  "This removes only the client timeline. Asset history, readings, bills, payments, and the client remain.":
    "يحذف هذا سجل العميل فقط. تبقى سجلات الأصول والقراءات والفواتير والمدفوعات والعميل كما هي.",
  "Readings inserted": "القراءات المدخلة",
  "Readings created": "القراءات المنشأة",
  "AI status": "حالة الذكاء الاصطناعي",
  Note: "ملاحظة",
  Uploaded: "تاريخ الرفع",
  processing: "قيد المعالجة",
  failed: "فاشلة",
  active: "نشط",
  "Analysis failed": "فشل التحليل",
  "Financial and technical analysis across cabinets, usage, bills, collections and expenses — answered from your live data with a semantic layer and read-only queries.":
    "تحليل مالي وفني للخزائن والاستهلاك والفواتير والتحصيلات والمصاريف — يُجاب من بياناتك الحية بطبقة دلالية واستعلامات للقراءة فقط.",
  "Ask the analyst": "اسأل المحلل",
  "Every answer is grounded in queries against your tenant's data and stored in history below.":
    "كل إجابة مبنية على استعلامات من بيانات مؤسستك وتُحفظ في السجل بالأسفل.",
  "e.g. Which zone collects worst and why? What is my net result this month vs last? Which 5 clients owe the most?":
    "مثل: أي منطقة تحصيلها الأسوأ ولماذا؟ ما صافي نتيجتي هذا الشهر مقارنة بالماضي؟ أي 5 عملاء عليهم الأكثر؟",
  "Analysis level": "مستوى التحليل",
  "Level: auto (agent decides)": "المستوى: تلقائي (الوكيل يقرر)",
  "Whole utility": "المنشأة كاملة",
  "Billing period (month)": "فترة الفوترة (شهر)",
  "Collector performance": "أداء المحصلين",
  "Expenses & profitability": "المصاريف والربحية",
  Analyze: "حلّل",
  "Analyzing…": "جارٍ التحليل…",
  "analyzing…": "جارٍ التحليل…",
  "Ctrl+Enter to submit": "Ctrl+Enter للإرسال",
  "History cleared": "مُسح السجل",
  "Clear failed": "فشل المسح",
  "Clear history": "مسح السجل",
  "No analyses yet — ask your first question above.":
    "لا تحليلات بعد — اطرح سؤالك الأول بالأعلى.",
  "{count} tool calls{model}": "{count} استدعاء أداة{model}",
  "Evidence — tool calls": "الأدلة — استدعاءات الأدوات",
  "Overview snapshot": "لقطة عامة",
  "Health report": "تقرير الحالة",
  "Data query": "استعلام بيانات",
  Calculation: "حساب",
  // ── Analyst suggested prompts ──────────────────────────────────────────
  "Business health": "صحة الأعمال",
  "Payment issues": "مشاكل الدفع",
  "Operators & readings": "الموظفون والقراءات",
  "Cost analysis": "تحليل التكاليف",
  Network: "الشبكة",
  // ── Analyst UI: suggestions, friendly errors ───────────────────────────
  "Suggested prompts": "اقتراحات جاهزة",
  "More suggestions": "مقترحات إضافية",
  "Fewer suggestions": "إخفاء المقترحات",
  "Technical details": "تفاصيل تقنية",
  "The AI model is temporarily overloaded — please try again in a moment.":
    "نموذج الذكاء الاصطناعي محمّل فوق طاقته مؤقتًا — حاول مجددًا بعد قليل.",
  "The AI model is rate-limited right now — please try again in a minute.":
    "تم تجاوز حد استخدام نموذج الذكاء الاصطناعي حاليًا — حاول مجددًا بعد دقيقة.",
  "The AI service rejected the request — check the model and API key in Settings.":
    "رفضت خدمة الذكاء الاصطناعي الطلب — تحقق من النموذج ومفتاح API في الإعدادات.",
  "The configured AI model was not found — pick another model in Settings.":
    "لم يُعثر على نموذج الذكاء الاصطناعي المضبوط — اختر نموذجًا آخر من الإعدادات.",
  "The AI request timed out — please try again.":
    "انتهت مهلة طلب الذكاء الاصطناعي — حاول مجددًا.",
  "Something went wrong while contacting the AI model.":
    "حدث خطأ أثناء التواصل مع نموذج الذكاء الاصطناعي.",
  "Payment health check": "فحص حالة المدفوعات",
  "Overdue clients": "العملاء المتأخرون",
  "Stuck approvals": "موافقات معلّقة",
  "Top 10 debtors": "أكبر 10 مدينين",
  "Compare collectors": "مقارنة المحصلين",
  "Silent collectors": "محصلون صامتون",
  "Collector month vs month": "المحصلون شهراً بشهر",
  "Reading coverage": "تغطية القراءات",
  "Stale meters": "عدادات بلا قراءة",
  "Net result": "النتيجة الصافية",
  "Expense spikes": "قفزات المصاريف",
  "Cost structure": "هيكل التكاليف",
  "Consumption drops": "انخفاضات الاستهلاك",
  "kWh trend": "اتجاه الكيلوواط",
  "Top consumers": "أكبر المستهلكين",
  "Network health": "صحة الشبكة",
  "Zone comparison": "مقارنة المناطق",
  "Full health check": "فحص شامل للحالة",
  "Collection rate change": "تغيّر نسبة التحصيل",
  "Ask anything about your utility, or pick a suggestion below — e.g. Which zone collects worst and why?":
    "اسأل أي شيء عن منشأتك أو اختر اقتراحًا بالأسفل — مثل: أي منطقة تحصيلها الأسوأ ولماذا؟",
  "Give me a payment health check: pending approvals, rejections, overdue bills, and what needs my attention first.":
    "راجع معي حالة المدفوعات: الموافقات المعلقة والرفوف والفواتير المتأخرة وما يحتاج انتباهي أولًا.",
  "Which clients have overdue bills and how much do they owe? Prioritize by amount.":
    "أي العملاء لديهم فواتير متأخرة وكم مديونيتهم؟ رتّبهم حسب المبلغ.",
  "How many collections are pending my approval, since when, and how much money is stuck?":
    "كم تحصيلًا بانتظار موافقتي، ومنذ متى، وكم مالًا معطلًا؟",
  "List the 10 clients who owe the most, with their balances and last payment date.":
    "أدرج أكبر 10 عملاء مديونية مع أرصدتهم وتاريخ آخر دفعة.",
  "Compare my collectors: who is performing well, who has a low approval rate, and who is silent?":
    "قارن محصّليّ: من يبدع، ومن نسبة قبوله منخفضة، ومن لم يُسجّل شيئًا؟",
  "Are there collectors with zero activity or zones without a collector assigned?":
    "هل يوجد محصلون بلا أي نشاط أو مناطق بلا محصل؟",
  "How much did each collector collect this month vs last month?":
    "كم حصّل كل محصل هذا الشهر مقارنة بالشهر الماضي؟",
  "Are field operators keeping up with meter readings? Show coverage for the current period and who is behind.":
    "هل يواكب موظفو الحقل قراءات العدادات؟ اعرض تغطية الشهر الحالي ومن يكت خلفًا.",
  "Which switches have no reading in 2+ months? These are unbilled revenue.":
    "أي المفاتيح بلا قراءة منذ شهرين أو أكثر؟ هذه إيرادات غير مفوترة.",
  "What is my net result this month vs last month, and which expense categories are growing?":
    "ما صافي نتيجتي هذا الشهر مقارنة بالماضي، وأي فئات المصاريف تنمو؟",
  "Did any expense category spike recently? Break down this month's expenses by category.":
    "هل ارتفعت أي فئة مصاريف مؤخرًا؟ فصّل مصاريف هذا الشهر حسب الفئة.",
  "Analyze my cost structure: expense ratio, biggest categories, and where I can save.":
    "حلّل هيكل تكاليفي: نسبة المصاريف وأكبر الفئات وأين يمكنني التوفير.",
  "Find consumption anomalies: switches whose usage dropped sharply month-over-month (possible tampering or idle meters).":
    "اكتشف شذوذات الاستهلاك: المفاتيح التي انخفض استهلاكها بشدة عن الشهر السابق (تلاعب محتمل أو عدادات متوقفة).",
  "What is my total kWh trend over the last 3 months and how does it compare to billed revenue?":
    "ما اتجاه إجمالي الكيلوواط خلال 3 أشهر وكيف يقارن بالإيراد المفوتر؟",
  "Who are my top 10 consumers, and how concentrated is my revenue on them?":
    "من أكبر 10 مستهلكين لدي، وكم تتركز إيراداتي عليهم؟",
  "Network health: offline or idle cabinets, unzoned cabinets, and zones without staff assigned.":
    "صحة الشبكة: خزائن معطلة أو ميتة، خزائن بلا منطقة، ومناطق بلا موظفين.",
  "Compare zones: revenue, collection rate, outstanding balances, and asset status per zone.":
    "قارن المناطق: الإيراد ونسبة التحصيل والأرصدة المستحقة وحالة الأصول لكل منطقة.",
  "Give me the full business health check: KPIs, detected issues, and your top recommendations.":
    "قدّم فحصًا شاملًا لصحة الأعمال: المؤشرات والمشاكل المكتشفة وأهم توصياتك.",
  "What is my collection rate this month vs last month, and why did it change?":
    "ما نسبة تحصيلي هذا الشهر مقارنة بالماضي، ولماذا تغيّرت؟",
  "Please choose an image file": "اختر ملف صورة",
  "Image must be 15 MB or smaller": "يجب أن تكون الصورة 15 ميغابايت أو أقل",
  "Photo updated": "تم تحديث الصورة",
  "Failed to upload photo": "فشل رفع الصورة",
  "Photo removed": "تم حذف الصورة",
  "Failed to remove photo": "فشل حذف الصورة",
  "Loading cabinet…": "جارٍ تحميل الخزنة…",
  "Cabinet not found.": "لم يُعثر على الخزنة.",
  "Back to cabinets": "العودة إلى الخزائن",
  "Client and cable code are required": "العميل ورمز الكابل مطلوبان",
  "Cable {code} added": "أُضيف الكابل {code}",
  "Could not add cable": "تعذر إضافة الكابل",
  "Client, switch code and cable code are required":
    "العميل ورمز المفتاح ورمز الكابل مطلوبة",
  "Switch {code} added": "أُضيف المفتاح {code}",
  "Could not add switch": "تعذر إضافة المفتاح",
  "Attached to this cabinet": "أُلحق بهذه الخزنة",
  "GPS:": "إحداثيات:",
  "{count} cable(s)": "{count} كابل",
  "{count} client(s)": "{count} عميل",
  "Cabinet photo": "صورة الخزنة",
  "No photo yet": "لا صورة بعد",
  "{name} photo": "صورة {name}",
  Replace: "استبدال",
  Upload: "رفع",
  Remove: "حذف",
  Cables: "الكابلات",
  "AI meter photos": "صور العدادات (ذكاء اصطناعي)",
  "Connected cabinets": "الخزائن المرتبطة",
  "Loading topology…": "جارٍ تحميل الشبكة…",
  "Loading this cabinet's connections…": "جارٍ تحميل اتصالات هذه الخزانة…",
  "Map existing": "ربط موجود",
  "View on map": "عرض على الخريطة",
  "New switch": "مفتاح جديد",
  "New cable": "كابل جديد",
  "No switches attached to this cabinet": "لا مفاتيح مرتبطة بهذه الخزنة",
  "No TV cables attached to this cabinet": "لا كابلات تلفاز مرتبطة بهذه الخزنة",
  "No meter photos uploaded for this cabinet":
    "لا صور عدادات مرفوعة لهذه الخزنة",
  "Cabinet history": "سجل الخزنة",
  "New TV cable in {name}": "كابل تلفاز جديد في {name}",
  "The cable will be attached to this TV cabinet and billed to the selected client.":
    "سيُلحق الكابل بخزنة التلفاز هذه ويُفوتر للعميل المحدد.",
  "New switch in {name}": "مفتاح جديد في {name}",
  "The switch will be attached to this electricity cabinet and billed to the selected client.":
    "سيُلحق المفتاح بخزنة الكهرباء هذه ويُفوتر للعميل المحدد.",
  "e.g. TV-014": "مثل TV-014",
  "Monthly price override ({currency})": "تجاوز السعر الشهري ({currency})",
  "Default: {money}": "الافتراضي: {money}",
  Percent: "النسبة",
  "e.g. 50": "مثل 50",
  "Add cable": "إضافة كابل",
  "Add switch": "إضافة مفتاح",
  "e.g. SW-201": "مثل SW-201",
  "e.g. CB-101": "مثل CB-101",
  "Billing mode": "نمط الفوترة",
  "Fixed price override ({currency})": "تجاوز السعر الثابت ({currency})",
  "Leave empty for default": "اتركه فارغًا للافتراضي",
  "Map existing {kind} to {name}": "ربط {kind} موجود بـ{name}",
  "Pick a {kind} attached to another {source} cabinet. It moves here; billing is unaffected.":
    "اختر {kind} مرتبطًا بخزنة {source} أخرى. ينتقل إلى هنا؛ الفوترة لا تتأثر.",
  "Search by {kind} code…": "ابحث برمز الـ{kind}…",
  "No items found": "لا عناصر",
  item: "عنصر",
  "Latest reading": "آخر قراءة",
  waived: "معفى",
  "Network map": "خريطة الشبكة",
  "Potential outage impact": "الأثر المحتمل لانقطاع التغذية",
  "Simulated outage impact": "أثر الانقطاع المحاكى",
  "Potential impact totals": "إجماليات الأثر المحتمل",
  "Simulated impact totals": "إجماليات الأثر المحاكى",
  "Loading settings": "جارٍ تحميل الإعدادات",
  "Settings are unavailable for this workspace. Ask a platform administrator to initialize its settings.":
    "إعدادات مساحة العمل غير متاحة. اطلب من مسؤول المنصة تهيئة إعداداتها.",
  "Simulate off": "محاكاة الإيقاف",
  "Restore cabinet": "استعادة الخزانة",
  "Clear simulations": "مسح المحاكاة",
  "Amperage offline": "الأمبيرات المتوقفة",
  "Simulated off / no supply": "إيقاف محاكى / لا تغذية",
  "Icon color = status:": "لون الأيقونة = الحالة:",
  "TV symbol": "رمز التلفاز",
  "Electricity symbol": "رمز الكهرباء",
  "Simulation from recorded cabinet links only; this does not change cabinet status or represent live supply.":
    "محاكاة اعتمادًا على روابط الخزائن المسجلة فقط؛ لا تغيّر حالة الخزانة ولا تمثل التغذية الفعلية.",
  "Customer links are summed per cabinet and can repeat across cabinets.":
    "يُجمع عدد ارتباطات العملاء لكل خزانة وقد يتكرر العميل بين الخزائن.",
  "{count} cabinets simulated off": "تمت محاكاة إيقاف {count} خزائن",
  "{count} cabinets selected for simulation":
    "تم اختيار {count} خزائن للمحاكاة",
  "Simulation is active: totals include selected cabinets and their recorded downstream links. This does not represent live supply.":
    "المحاكاة مفعّلة: تشمل الإجماليات الخزائن المحددة وروابط الخزائن التابعة المسجلة. ولا تمثل التغذية الفعلية.",
  "Total rated amperage": "إجمالي سعة التيار الاسمية",
  "Linked customers": "العملاء المرتبطون",
  "Total cabinets": "إجمالي الخزائن",
  "Connected devices": "الأجهزة المتصلة",
  "Total switches": "إجمالي المفاتيح",
  "Combined simulation follows selected trip points and recorded downstream cabinet links. It does not represent live supply.":
    "تتبع المحاكاة المجمعة نقاط الفصل المختارة وروابط الخزائن الفرعية المسجلة. ولا تمثل التغذية الفعلية.",
  "Estimate follows this cabinet's recorded downstream links. It does not represent live supply.":
    "يتبع التقدير روابط الخزائن الفرعية المسجلة لهذه الخزانة، ولا يمثل التغذية الفعلية.",
  "{count} tenant cabinets loaded": "تم تحميل {count} من خزائن المؤسسة",
  "Loading all tenant cabinets… {count} loaded":
    "جارٍ تحميل كل خزائن المؤسسة… تم تحميل {count}",
  "Loading all cabinets and summaries for the simulation…":
    "جارٍ تحميل كل الخزائن وملخصاتها للمحاكاة…",
  "The complete network will load before the simulation is calculated.":
    "سيتم تحميل الشبكة كاملة قبل حساب المحاكاة.",
  "Loading network…": "جارٍ تحميل الشبكة…",
  "Restore simulated outage for {code}": "استعادة محاكاة الانقطاع لـ {code}",
  "Simulate {code} off": "محاكاة إيقاف {code}",
  "Estimated from recorded downstream cabinet links. This is not live supply monitoring.":
    "تقدير مبني على روابط الخزائن الفرعية المسجلة، وليس مراقبة مباشرة للتغذية.",
  "Affected cabinets": "الخزائن المتأثرة",
  "Downstream cabinets": "الخزائن الفرعية",
  "Switches affected": "المفاتيح المتأثرة",
  "Customer links": "ارتباطات العملاء",
  "Rated switch capacity": "سعة المفاتيح الاسمية",
  "{amperage} A · {switches} switches · {customers} clients":
    "{amperage} أمبير · {switches} مفاتيح · {customers} عملاء",
  "Rated amperage affected": "سعة المفاتيح الاسمية المتأثرة",
  "Share of network": "النسبة من الشبكة",
  "Load Full Network to calculate complete downstream impact.":
    "حمّل الشبكة كاملة لحساب الأثر الكامل على الخزائن الفرعية.",
  "Impact follows recorded cabinet links only. Customer counts are summed per cabinet and may repeat across cabinets.":
    "يعتمد الأثر على روابط الخزائن المسجلة فقط. تُجمع أعداد العملاء لكل خزانة وقد يتكرر العميل بين الخزائن.",
  "Rated switch capacity; not measured current":
    "سعة المفاتيح الاسمية؛ وليست تيارًا مقاسًا",
  "Switch rating total and linked customers for this cabinet.":
    "إجمالي السعة الاسمية للمفاتيح والعملاء المرتبطين بهذه الخزانة.",
  "Explore a cabinet's direct connections or switch to the complete network.":
    "استكشف اتصالات الخزانة المباشرة أو انتقل إلى الشبكة كاملة.",
  "Loading network cabinets…": "جارٍ تحميل خزائن الشبكة…",
  "{count} cabinets in the network": "{count} خزانة في الشبكة",
  "Loading network cabinets… {count} loaded":
    "جارٍ تحميل خزائن الشبكة… تم تحميل {count}",
  "No cabinets to show": "لا توجد خزائن لعرضها",
  "Create cabinets and connect them to explore the network.":
    "أنشئ خزائن واربطها لاستكشاف الشبكة.",
  "Network explorer": "مستكشف الشبكة",
  "Network view": "عرض الشبكة",
  "Cabinet Focus": "تركيز على الخزانة",
  "Full Network": "الشبكة كاملة",
  "Find a cabinet by code or name": "ابحث عن خزانة بالرمز أو الاسم",
  Lens: "المؤشر",
  Amperage: "الأمبير",
  "Switch capacity": "سعة المفاتيح",
  Customers: "العملاء",
  "Size by": "تغيير الحجم حسب",
  "Loading cabinet summaries": "جارٍ تحميل ملخصات الخزائن",
  Find: "بحث",
  "This code is used by multiple cabinets. Choose the matching zone or record from the list.":
    "يُستخدم هذا الرمز لعدة خزائن. اختر المنطقة أو السجل المطابق من القائمة.",
  "Network summaries ready": "ملخصات الشبكة جاهزة",
  "Loading network summaries… ({count} of {total})":
    "جارٍ تحميل ملخصات الشبكة… ({count} من {total})",
  "{count} cabinets loaded · network incomplete":
    "تم تحميل {count} خزائن · الشبكة غير مكتملة",
  "Network graph. Drag a cabinet to move it; use zoom controls to explore.":
    "مخطط الشبكة. اسحب الخزانة لتحريكها واستخدم أدوات التكبير للاستكشاف.",
  "Cabinet connections graph. Power flows from upstream cabinets to downstream cabinets.":
    "مخطط اتصالات الخزائن. تتجه التغذية من الخزائن السابقة إلى الخزائن اللاحقة.",
  "Network flow tree. Cabinets are arranged from upstream to downstream; use zoom controls or search to explore.":
    "مخطط تدفق الشبكة. تُرتب الخزائن من المصدر إلى الفروع؛ استخدم التكبير أو البحث للاستكشاف.",
  "Cabinet connections graph. Lines point from upstream cabinets to downstream cabinets. Branch labels show connected switch capacity.":
    "مخطط اتصالات الخزائن. تشير الخطوط من الخزائن المغذية إلى الخزائن الفرعية. تعرض تسميات الفروع سعة المفاتيح المتصلة.",
  "Left-to-right cabinet connections. Branch labels show connected switch capacity, not live current.":
    "اتصالات الخزائن من اليسار إلى اليمين. تعرض تسميات الفروع سعة المفاتيح المتصلة، لا التيار الفعلي.",
  "Bubbles show total carried under the selected lens. Arrows show recorded upstream-to-downstream links, not live supply.":
    "تعرض الدوائر الإجمالي المنقول وفق المؤشر المحدد. وتشير الأسهم إلى الروابط المسجلة من الخزائن المغذية إلى الخزائن الفرعية، لا إلى التغذية الحية.",
  "Full network graph. Circles show recorded cabinet connections and the selected metric. Arrows show recorded links, not live supply.":
    "مخطط الشبكة كاملة. تعرض الدوائر اتصالات الخزائن والمؤشر المحدد. وتشير الأسهم إلى الروابط المسجلة، لا إلى التغذية الحية.",
  "Network graph. Arrows point from an upstream cabinet to a downstream cabinet. Use the keyboard arrow keys to navigate.":
    "مخطط الشبكة. تشير الأسهم من الخزانة المغذية إلى الخزانة الفرعية. استخدم مفاتيح الأسهم للتنقل.",
  "hidden connected cabinets": "خزائن متصلة مخفية",
  "recorded connection; not live supply": "اتصال مسجل؛ وليس تغذية حية",
  "connected switch capacity; not live current":
    "سعة المفاتيح المتصلة؛ وليست تيارًا مقاسًا مباشرًا",
  "Switch capacity is summed from configured switch ratings; it is not live measured current.":
    "تُجمع سعة المفاتيح من قيمها الاسمية المسجلة، ولا تمثل تيارًا مقاسًا مباشرًا.",
  "recorded connection; supply state unknown":
    "اتصال مسجل؛ حالة التغذية غير معروفة",
  Upstream: "أعلى الشبكة",
  Downstream: "أسفل الشبكة",
  "Upstream path": "مسار التغذية السابق",
  "Share of recorded network": "الحصة من الشبكة المسجلة",
  "Total carried": "الإجمالي المنقول",
  "Not connected": "غير متصلة",
  "Simulate trip of {cabinet}": "محاكاة فصل {cabinet}",
  "Restore {cabinet}": "استعادة {cabinet}",
  "Simulation from recorded connections, not live supply.":
    "محاكاة اعتمادًا على الاتصالات المسجلة، وليست تغذية مباشرة.",
  "Simulated outage": "انقطاع محاكى",
  "{customers} customers affected": "تأثر {customers} عميلًا",
  "Some cabinet summary values are unavailable.":
    "بعض ملخصات الخزائن غير متاحة.",
  "{count} connection loops were ignored to keep the graph navigable.":
    "تم تجاهل {count} حلقة اتصال لتسهيل التنقل في المخطط.",
  "{count} connection loops ignored": "تم تجاهل {count} حلقات اتصال",
  "Cabinet summaries are loading. Values not yet available appear as a dash.":
    "جارٍ تحميل ملخصات الخزائن. تظهر القيم غير المتاحة بعد بشرطة.",
  "{count} cabinets · network fully loaded":
    "{count} خزائن · اكتمل تحميل الشبكة",
  "{shown} of {total} connected cabinets visible · {hidden} hidden in collapsed branches":
    "يظهر {shown} من أصل {total} خزانة متصلة · {hidden} مخفية ضمن الفروع المطوية",
  "{count} cabinets loaded · loading the complete network…":
    "تم تحميل {count} خزائن · جارٍ تحميل الشبكة كاملة…",
  "{count} cabinets loaded · loading paused":
    "تم تحميل {count} خزائن · التحميل متوقف مؤقتًا",
  "Pause loading": "إيقاف التحميل مؤقتًا",
  "Continue loading": "متابعة التحميل",
  "The network is incomplete while remaining cabinet pages load. Connections to cabinets not loaded yet may not appear.":
    "الشبكة غير مكتملة أثناء تحميل صفحات الخزائن المتبقية. قد لا تظهر الاتصالات بالخزائن التي لم تُحمّل بعد.",
  "This network view is incomplete. Resume loading to include the remaining cabinets and connections.":
    "عرض الشبكة غير مكتمل. استأنف التحميل لإظهار الخزائن والاتصالات المتبقية.",
  "Selected cabinet and direct connections":
    "الخزانة المحددة واتصالاتها المباشرة",
  "Power comes from": "مصدر التغذية",
  "Cabinet Focus flow. Select an upstream or downstream cabinet to follow its connections.":
    "عرض مسار الخزانة. اختر خزانة مغذية أو فرعية لمتابعة اتصالاتها.",
  "No upstream cabinet is recorded.": "لا توجد خزانة مغذية مسجلة.",
  "Show less": "عرض أقل",
  "Show {count} more": "عرض {count} إضافية",
  "No zone recorded": "لا توجد منطقة مسجلة",
  "Connection is recorded; current supply state is not stored.":
    "الاتصال مسجل، لكن حالة التغذية الحالية غير محفوظة.",
  "See full network": "عرض الشبكة كاملة",
  "Power goes to": "الخزائن التي تتغذى منها",
  "No downstream cabinets are recorded.": "لا توجد خزائن فرعية مسجلة.",
  "connected cabinets": "خزائن متصلة",
  "Select a cabinet to follow its branch. Branch totals include every connected cabinet below it.":
    "اختر خزانة لمتابعة فرعها. تشمل مجاميع الفرع كل الخزائن المتصلة أسفلها.",
  "Choose a cabinet to focus the network.": "اختر خزانة للتركيز عليها.",
  Fit: "ملاءمة العرض",
  "Full network graph. Drag to move; use zoom controls to explore.":
    "مخطط الشبكة كاملة. اسحب للتحريك واستخدم أدوات التكبير للاستكشاف.",
  "Cabinet connections": "اتصالات الخزائن",
  "supply state unknown": "حالة التغذية غير معروفة",
  "Dashed links show recorded cabinet connections; direction follows the stored parent link.":
    "الخطوط المتقطعة تمثل اتصالات الخزائن المسجلة، واتجاهها يتبع رابط الخزانة الأم.",
  "Select a cabinet to see its details.": "اختر خزانة لعرض تفاصيلها.",
  "None recorded": "لا توجد بيانات مسجلة",
  "Cabinet details": "تفاصيل الخزانة",
  selected: "محدد",
  "The cabinet relationship is recorded. Live supply status is not available in this data.":
    "علاقة الخزانة مسجلة. حالة التغذية المباشرة غير متاحة ضمن هذه البيانات.",
  "Focus on this cabinet": "التركيز على هذه الخزانة",
  "Network minimap; click a cabinet to navigate":
    "خريطة مصغرة للشبكة؛ انقر خزانة للانتقال إليها",
  "Network minimap; click a point to navigate":
    "خريطة مصغرة للشبكة؛ انقر نقطة للانتقال إليها",
  "Find in full network": "ابحث في الشبكة كاملة",
  switches: "المفاتيح",
  "Choose a cabinet to see details.": "اختر خزانة لعرض التفاصيل.",
  "No supply (simulation)": "لا توجد تغذية (محاكاة)",
  "Map data are limited to loaded pages until more are loaded.":
    "بيانات الخريطة تقتصر على الصفحات المحملة حتى تحميل المزيد.",
  "Every cabinet with GPS coordinates, color-coded by kind and status.":
    "كل خزنة لديها إحداثيات GPS، ملوّنة حسب النوع والحالة.",
  "Every switch plotted at its cabinet's location, color-coded by type.":
    "كل مفتاح مرسوم عند موقع خزنته، ملوّن حسب النوع.",
  "Click a pin to locate it · double-click to open details.":
    "انقر الدبوس لتحديده · نقرة مزدوجة لفتح التفاصيل.",
  Topology: "الهيكل الشبكي",
  Map: "الخريطة",
  Vertical: "عمودي",
  Spider: "شعاعي",
  Horizontal: "أفقي",
  "Vertical flow": "تدفق عمودي",
  "Spider view": "عرض شعاعي",
  "Horizontal flow": "تدفق أفقي",
  "Explore cabinet connections in vertical, spider, or horizontal layouts.":
    "استكشف اتصالات الخزائن بعروض عمودية أو شعاعية أو أفقية.",
  "View cabinet locations and recorded feed paths on the map.":
    "اعرض مواقع الخزائن ومسارات التغذية المسجلة على الخريطة.",
  "Need attention": "تحتاج إلى متابعة",
  "Matching cabinets": "الخزائن المطابقة",
  "Loading cabinets… {count} loaded": "جارٍ تحميل الخزائن… تم تحميل {count}",
  "Search code, name, or zone…": "ابحث بالرمز أو الاسم أو المنطقة…",
  "Filter by cabinet status": "تصفية حسب حالة الخزانة",
  "No cabinets match that search.": "لا توجد خزائن تطابق البحث.",
  "Select to trace the feed. Double-click a cabinet to open its full details. Drag a cabinet to reposition it.":
    "حدد خزانة لتتبع التغذية. انقر نقرًا مزدوجًا لفتح التفاصيل، واسحبها لتغيير موضعها.",
  "Degraded feed": "تغذية متأثرة",
  "Close details": "إغلاق التفاصيل",
  "Rated capacity": "السعة الاسمية",
  "Direct downstream": "الخزائن الفرعية المباشرة",
  "Fit screen": "ملاءمة الشاشة",
  "Hide details": "إخفاء التفاصيل",
  "Reset positions": "إعادة ضبط المواضع",
  "Fullscreen diagram": "عرض المخطط بملء الشاشة",
  "Exit fullscreen": "الخروج من ملء الشاشة",
  "Network cabinet summary": "ملخص خزائن الشبكة",
  "Pan canvas": "تحريك المخطط",
  "Pan active": "وضع التحريك مفعّل",
  "Drag the canvas to pan the diagram": "اسحب خلفية المخطط لتحريكه",
  "Pan mode is active. Drag anywhere in the diagram to move it; turn pan mode off to drag cabinets.":
    "وضع التحريك مفعّل. اسحب أي مكان في المخطط لتحريكه؛ أوقف الوضع لسحب الخزائن.",
  "Recorded feed direction": "اتجاه التغذية المسجل",
  "matching cabinets": "خزائن مطابقة",
  visible: "مرئية",
  "No cabinets match these filters.": "لا توجد خزائن تطابق عوامل التصفية.",
  "Cabinet feed diagram": "مخطط تغذية الخزائن",
  "Recorded cabinet feed hierarchy": "التسلسل الهرمي لتغذية الخزائن المسجل",
  "Collapse {code} branch": "طي فرع {code}",
  "Expand {code} branch": "توسيع فرع {code}",
  "Connected from · upstream": "متصل من · المنبع",
  "Connected cabinets · downstream": "الخزائن المتصلة · المصب",
  "Upstream cabinet": "خزانة المنبع",
  "Downstream cabinet": "خزانة المصب",
  "This cabinet is a network root.": "هذه الخزانة نقطة بداية في الشبكة.",
  "No downstream cabinets are linked.": "لا توجد خزائن متصلة في اتجاه المصب.",
  "This diagram shows saved cabinet hierarchy, not live electrical supply.":
    "يعرض هذا المخطط التسلسل الهرمي المحفوظ للخزائن، وليس التغذية الكهربائية الفعلية.",
  "Drag to arrange nodes; use Expand/Collapse to explore branches. Saved order is not changed.":
    "اسحب لترتيب العقد واستخدم التوسيع والطي لاستكشاف الفروع. لا يتغير الترتيب المحفوظ.",
  "Flow follows saved parent → child links":
    "يتبع التدفق روابط الخزائن المسجلة من الأصل إلى الفرع",
  "All kinds": "كل الأنواع",
  "TV cabinets": "خزائن التلفاز",
  "Electricity cabinets": "خزائن الكهرباء",
  "Internet cabinets": "خزائن الإنترنت",
  "All types": "كل الأنواع",
  "{n} of {total} cabinets": "{n} من {total} خزنة",
  "{n} of {total} switches": "{n} من {total} مفتاح",
  "Ring color = status:": "لون الحلقة = الحالة:",
  "feed: parent → child": "تغذية: من الأم إلى الابن",
  "degraded feed": "تغذية متدهورة",
  "(degraded feed)": "(تغذية متدهورة)",
  "No cabinets match the current filters, or none have GPS coordinates yet. Add latitude/longitude on the Cabinets page.":
    "لا خزائن تطابق الفلاتر الحالية، أو لا تملك أي منها إحداثيات GPS بعد. أضف خط العرض/الطول من صفحة الخزائن.",
  "No cabinets have GPS coordinates yet.":
    "لا توجد خزائن بإحداثيات GPS حتى الآن.",
  "No switches match the current filters, or their cabinets have no GPS coordinates yet.":
    "لا مفاتيح تطابق الفلاتر الحالية، أو خزائنها بلا إحداثيات GPS بعد.",
  "Open details": "فتح التفاصيل",
  "Click to locate on map · double-click to open details":
    "انقر للتحديد على الخريطة · نقرة مزدوجة لفتح التفاصيل",
  "no zone": "بدون منطقة",
  "No switches match the filters.": "لا مفاتيح تطابق الفلاتر.",
  "No cabinets match the filters.": "لا خزائن تطابق الفلاتر.",
  "Search cabinets": "ابحث عن الخزائن",
  "Search by name, number, or ID": "ابحث بالاسم أو الرقم أو المعرّف",
  "Search name, code, zone or location…":
    "ابحث بالاسم أو الرمز أو المنطقة أو الموقع…",
  "Clear search": "مسح البحث",
  "{matching} of {count} cabinets match": "{matching} من {count} خزنة مطابقة",
  "Missing GPS": "بلا إحداثيات GPS",
  "Every cabinet in this filter is mapped.":
    "كل خزنة في هذا التصفية مرسومة على الخريطة.",
  "add coordinates": "أضف الإحداثيات",
  "{count} TV cables tracked": "{count} كابل تلفاز متتبع",
  "{count} switches tracked": "{count} مفتاح متتبع",
  " (simulated — add WhatsApp keys to go live)":
    " (محاكاة — أضف مفاتيح واتساب للإرسال الحقيقي)",
  " — {count} will be skipped": " — سيتم تخطي {count}",
  ". A template is assigned to this status — create its task now, or skip it.":
    ". قالب مرتبط بهذه الحالة — أنشئ مهمته الآن أو تخطَّها.",
  "All active clients": "كل العملاء النشطين",
  "There is no recipient cap. All matching active clients are processed in background batches; clients without a valid phone number are skipped.":
    "لا يوجد حد لعدد المستلمين. تُعالج جميع العملاء النشطين المطابقين على دفعات؛ ويتم تخطي من لا يملك رقم هاتف صالحًا.",
  "All matching active clients": "كل العملاء النشطين المطابقين",
  "At least {count} matching active client(s); all matches will be processed":
    "ما لا يقل عن {count} من العملاء النشطين المطابقين؛ ستتم معالجة الجميع",
  "Choose a template to continue": "اختر قالبًا للمتابعة",
  "Clear local filters to continue": "امسح عوامل التصفية المحلية للمتابعة",
  "Counting matching clients…": "جارٍ عدّ العملاء المطابقين…",
  "Client needs a valid phone number": "يحتاج العميل إلى رقم هاتف صالح",
  "No matching active clients": "لا يوجد عملاء نشطون مطابقون",
  "Bulk WhatsApp reminders include active clients only.":
    "تذكيرات واتساب الجماعية تشمل العملاء النشطين فقط.",
  "Reminder delivery progress": "تقدم إرسال التذكيرات",
  "Preparing the first batch…": "جارٍ تجهيز الدفعة الأولى…",
  "Reminder run started. All matching clients will be processed in batches.":
    "بدأت عملية التذكير. ستتم معالجة جميع العملاء المطابقين على دفعات.",
  "Send reminder": "أرسل التذكير",
  "Send to all {count} matching active clients":
    "أرسل إلى جميع العملاء النشطين المطابقين وعددهم {count}",
  "Clients processed": "العملاء الذين تمت معالجتهم",
  Queued: "في قائمة الانتظار",
  Sent: "تم الإرسال",
  "Skipped / failed": "تم التخطي / فشل",
  Starting: "جارٍ البدء",
  "Starting…": "جارٍ البدء…",
  "The search applies to the whole tenant, not just the rows currently loaded.":
    "يُطبق البحث على مساحة العمل كاملة، وليس الصفوف المحمّلة حاليًا فقط.",
  "Any (table filter)": "أي (تصفية الجدول)",
  "Appended to the template title so the task points at this device.":
    "يُلحق بعنوان القالب لتشير المهمة إلى هذا الجهاز.",
  Approved: "معتمدة",
  Archived: "مؤرشفة",
  Audience: "الجمهور",
  "Auto-created after {label} changed status to {status} (zone {zone}).":
    "أُنشئت تلقائيًا بعد تغيير حالة {label} إلى {status} (منطقة {zone}).",
  "Auto-created after {label} changed status to {status}.":
    "أُنشئت تلقائيًا بعد تغيير حالة {label} إلى {status}.",
  "Back to this cabinet's neighborhood": "العودة إلى محيط هذه الخزنة",
  "Bigger or smaller canvas": "تكبير أو تصغير اللوحة",
  "Clear selection": "مسح التحديد",
  "Collapse all": "طي الكل",
  "Collapse all zones": "طي كل المناطق",
  Compact: "مضغوط",
  "Compact view": "عرض مضغوط",
  "Create a follow-up task?": "إنشاء مهمة متابعة؟",
  "Create accounts with phone numbers and temporary passwords. Users change their password at first login.":
    "أنشئ حسابات بأرقام هواتف وكلمات مرور مؤقتة. يغيّر المستخدمون كلمة المرور عند أول دخول.",
  "Create plain task": "إنشاء مهمة عادية",
  "Create task": "إنشاء مهمة",
  "Create template": "إنشاء القالب",
  "Creating…": "جارٍ الإنشاء…",
  "Defaults to the field operator assigned to {zone} — change it if someone else should handle it.":
    "افتراضيًا الموظف الميداني المسند إلى {zone} — غيّره إن كان غيره من سيتولى الأمر.",
  "Delete selected ({count})": "حذف المحدد ({count})",
  "Photo deleted{readings}": "تم حذف الصورة{readings}",
  "Delete {code}? It archives automatically if it has readings.":
    "حذف {code}؟ سيُأرشف تلقائيًا إذا كانت له قراءات.",
  "Edit switch {code}": "تعديل المفتاح {code}",
  "Delete switch {code}": "حذف المفتاح {code}",
  "Delete {count} meter photo(s)?": "حذف {count} صورة عدادات؟",
  "e.g. 3.00": "مثال 3.00",
  Details: "التفاصيل",
  "Due date": "تاريخ الاستحقاق",
  "Edit template": "تعديل القالب",
  Event: "الحدث",
  "Every send is logged.": "كل إرسال يُسجل.",
  "Exit full screen": "الخروج من ملء الشاشة",
  "Expand all": "توسيع الكل",
  "Expand all zones": "توسيع كل المناطق",
  Expanded: "موسع",
  "Expanded view": "عرض موسع",
  "Failed to create task": "فشل إنشاء المهمة",
  "Failed to delete template": "فشل حذف القالب",
  "Failed to save template": "فشل حفظ القالب",
  "Failed to send reminders": "فشل إرسال التذكيرات",
  "Failed to void bill": "فشل إلغاء الفاتورة",
  "Field operator": "موظف ميداني",
  "Filtered clients": "العملاء المفلترة",
  "Clear zone/cabinet filters and use a search of at least 2 characters to target the full filtered audience. Some table filters currently apply only to loaded pages.":
    "أزل تصفية المنطقة أو الخزانة واستخدم بحثًا من حرفين على الأقل لاستهداف كل النتائج. بعض تصفيات الجدول تنطبق حاليًا على الصفحات المحمّلة فقط.",
  "Counting clients…": "جارٍ عدّ العملاء…",
  "Clear local-only filters": "أزل عوامل التصفية المحلية",
  "{count} active client(s)": "{count} عميل نشط",
  "{count} matching active client(s)": "{count} عميل نشط مطابق",
  "Find & highlight": "بحث وتحديد",
  "Fixed cost per switch": "التكلفة الثابتة لكل مفتاح",
  "Follow up: {label}": "متابعة: {label}",
  "Full screen (Esc exits)": "ملء الشاشة (Esc للخروج)",
  "Open full screen": "فتح ملء الشاشة",
  "Hide cabinet details": "إخفاء تفاصيل الخزانة",
  "Show cabinet details": "إظهار تفاصيل الخزانة",
  "{count} cabinet codes are reused across distinct records: {codes}. The graph keeps separate records and identifies them when selected.":
    "تُستخدم {count} رموز خزائن لسجلات مختلفة: {codes}. يعرض الرسم كل سجل منفصلاً ويميّزه عند تحديده.",
  "Grid feed": "تغذية من الشبكة",
  "Hide fed cabinets": "إخفاء الخزائن المُغذّاة",
  "Highlight code or name…": "حدّد برمز أو اسم…",
  "Manage templates": "إدارة القوالب",
  "Mark all read": "تعليم الكل كمقروء",
  Maximize: "تكبير",
  "Maximize the graph": "تكبير الرسم",
  "Message body": "نص الرسالة",
  "Mirrors the {count} client(s) currently visible in the table.":
    "يطابق {count} عميل الظاهرين حاليًا في الجدول.",
  Move: "نقل",
  "Network topology — full screen": "الهيكل الشبكي — ملء الشاشة",
  "New template": "قالب جديد",
  "New template…": "قالب جديد…",
  "No cabinets match this type filter.": "لا خزائن تطابق تصفية النوع هذه.",
  "No changes recorded yet — edits, status changes and removals will appear here.":
    "لا تغييرات مسجلة بعد — التعديلات وتغييرات الحالة والحذف ستظهر هنا.",
  "No matches found": "لا نتائج مطابقة",
  "No task": "لا مهمة",
  "No task template is assigned to the “{status}” status yet. You can still create a plain follow-up task below, or ask a tenant admin to add a template on the Tasks page.":
    "لا قالب مهام مرتبط بحالة «{status}» بعد. لا يزال بإمكانك إنشاء مهمة متابعة عادية بالأسفل، أو اطلب من مدير المؤسسة إضافة قالب من صفحة المهام.",
  "No tasks match this view.": "لا مهام تطابق هذا العرض.",
  "Nothing yet — you're all caught up.": "لا شيء بعد — أنت على اطلاع بكل شيء.",
  "One client": "عميل واحد",
  "Open details →": "فتح التفاصيل ←",
  Partial: "جزئية",
  Pending: "معلقة",
  "Pick a client…": "اختر عميلًا…",
  "Pick a template first": "اختر قالبًا أولًا",
  "Pick a template…": "اختر قالبًا…",
  "Placeholders:": "العناصر النائبة:",
  "Preview for {name}": "معاينة لـ{name}",
  "Price per kWh": "السعر لكل ك.و.س",
  "Recorded by": "سجّله",
  Rejected: "مرفوضة",
  "Reminders: {summary}": "التذكيرات: {summary}",
  "Reset zoom": "إعادة الضبط",
  "Save template": "حفظ القالب",
  Scope: "النطاق",
  "Search clients…": "ابحث عن عميل…",
  "Search tasks…": "ابحث في المهام…",
  "Search team members…": "ابحث في أعضاء الفريق…",
  "Search…": "ابحث…",
  "Select…": "اختر…",
  "Send a payment reminder to": "أرسل تذكير دفع إلى",
  "Send to {count} client(s)": "إرسال إلى {count} عميل",
  "Sending via your saved Meta WhatsApp account (Settings).":
    "الإرسال عبر حساب واتساب Meta المحفوظ (الإعدادات).",
  "Sending…": "جارٍ الإرسال…",
  "Show every cabinet in the network": "إظهار كل خزائن الشبكة",
  "Show every child": "إظهار كل الأبناء",
  "Show first children only": "إظهار الأبناء المباشرين فقط",
  "Show or hide every branch": "إظهار أو إخفاء كل الفروع",
  "Show {count} fed cabinet(s)": "إظهار {count} خزنة مُغذاة",
  "Sign in": "تسجيل الدخول",
  Suspended: "موقوفة",
  "TV Cables": "كابلات التلفاز",
  "Table view": "عرض الجدول",
  Task: "المهمة",
  "Task created for {label}": "أُنشئت المهمة لـ{label}",
  "Task title": "عنوان المهمة",
  "Task title (optional extra)": "عنوان المهمة (إضافة اختيارية)",
  Template: "القالب",
  "Template created": "أُنشئ القالب",
  "Template deleted": "حُذف القالب",
  "Template name": "اسم القالب",
  "Template needs a name and a task title": "القالب يحتاج اسمًا وعنوان مهمة",
  "Template updated": "حُدّث القالب",
  "The selected cabinet is outside the current type filter.":
    "الخزنة المحددة خارج تصفية النوع الحالية.",
  "This cabinet": "هذه الخزنة",
  "Timeline view": "عرض الخط الزمني",
  "Type filter": "تصفية النوع",
  "Uploading…": "جارٍ الرفع…",
  "View switch {code} details": "عرض تفاصيل المفتاح {code}",
  "Void bill": "إلغاء الفاتورة",
  "WhatsApp bill reminders": "تذكيرات فواتير واتساب",
  "Whole network": "كل الشبكة",
  "Without WhatsApp credentials (yours or the platform's), messages are simulated (no real WhatsApp traffic).":
    "بدون بيانات اعتماد واتساب (خاصة أو الخاصة بالمنصة)، تُحاكى الرسائل (بلا مرور واتساب حقيقي).",
  "Zoom (or scroll on the graph)": "تكبير (أو مرر على الرسم)",
  "Zoom in": "تكبير",
  "Zoom out": "تصغير",
  "a filtered group of clients": "مجموعة عملاء مفلترة",
  "all active clients": "كل العملاء النشطين",
  "are filled per client.": "تُملأ لكل عميل.",
  cabinet: "خزنة",
  due: "مستحق",
  "e.g. Monthly bill reminder": "مثل تذكير فاتورة شهري",
  "feed (animated)": "تغذية (متحركة)",
  "flow: left → right": "الاتجاه: من اليسار إلى اليمين",
  "just now": "الآن",
  "not functioning": "لا يعمل",
  "one client": "عميل واحد",
  "over WhatsApp. Placeholders like": "عبر واتساب. العناصر النائبة مثل",
  "scroll to zoom · drag to pan · Esc to exit":
    "مرر للتكبير · اسحب للتحرك · Esc للخروج",
  "this zone": "هذه المنطقة",
  "zone “{zone}”": "منطقة «{zone}»",
  "{code} · no phone": "{code} · بلا هاتف",
  "{count} cabinets · {unlinked} fed directly from the grid":
    "{count} خزنة · {unlinked} تُغذى مباشرة من الشبكة",
  "{count} failed": "فشل {count}",
  "{count} in view (of {total}) — centered on {code}":
    "{count} في العرض (من {total}) — متمركز على {code}",
  "{count} of {total} selected client(s) can be messaged (phone on file)":
    "{count} من {total} عميل محدد يمكن مراسلتهم (هاتف مسجل)",
  "{count} recipient(s)": "{count} مستلم",
  "{count} sent": "أُرسل {count}",
  "{count} skipped (no phone)": "تخطي {count} (بلا هاتف)",
  "{count}d ago": "قبل {count} يوم",
  "{count}h ago": "قبل {count} ساعة",
  "{count}m ago": "قبل {count} دقيقة",
  "{label} ({code}) — click for switches & details":
    "{label} ({code}) — انقر للمفاتيح والتفاصيل",
  "{label} is now": "{label} أصبحت الآن",
  "{name} (zone field operator)": "{name} (موظف ميداني للمنطقة)",
  "{title} — {label}": "{title} — {label}",
  "Failed to save task": "فشل حفظ المهمة",
  "Failed to move task": "فشل نقل المهمة",
  "Give the task a title": "أعطِ المهمة عنوانًا",
  " and assigned": " وأُسندت",
  "You can only move your own or assigned tasks":
    "يمكنك نقل مهامك أو المهام المسندة إليك فقط",
  "Start from a template": "ابدأ من قالب",
  "Blank task — pick a template to pre-fill":
    "مهمة فارغة — اختر قالبًا للتعبئة",
  "Blank task (no template)": "مهمة فارغة (بلا قالب)",
  "Templates pre-fill title, description, priority and default assignee — you can still edit everything below.":
    "القوالب تملأ العنوان والوصف والأولوية والمسند الافتراضي — يمكنك تعديل كل شيء بالأسفل.",
  "e.g. Replace burnt switch SW-002": "مثل استبدال المفتاح المحترق SW-002",
  "What needs to be done?": "ما المطلوب إنجازه؟",
  "Task templates": "قوالب المهام",
  "Reusable blueprints for follow-up work. Each template is tied to a status change on one device family — cabinets use operational / maintenance / offline, while TV cables and switches use active / suspended / archived. When someone saves that status change, the app offers to create the template's task with a suggested assignee.":
    "قوالب جاهزة للأعمال المتابعة. كل قالب مرتبط بتغيير حالة لعائلة أجهزة — الخزائن تستخدم تعمل / صيانة / متوقفة، وكابلات التلفاز والمفاتيح تستخدم نشط / موقوف / مؤرشف. عند حفظ تغيير الحالة يعرض التطبيق إنشاء مهمة القالب مع مسند مقترح.",
  "No templates yet — create the first one below.":
    "لا قوالب بعد — أنشئ الأول بالأسفل.",
  "When to offer this task": "متى تُعرض هذه المهمة",
  "Fires when": "تُطلق عند",
  "e.g. Inspect cabinet after maintenance flag":
    "مثل فحص الخزنة بعد وسم الصيانة",
  "What should the assignee check or do?": "ماذا يفحص المسند إليه أو ينفذ؟",
  "Default assignee": "المسند إليه الافتراضي",
  "No default — picked at creation": "بلا افتراضي — يُختار عند الإنشاء",
  "New instead": "جديد بدلًا من ذلك",
  "Switch not found.": "لم يُعثر على المفتاح.",
  "Full details, billing configuration and reading history.":
    "التفاصيل الكاملة وإعداد الفوترة وسجل القراءات.",
  "Reading history": "سجل القراءات",
  "No readings yet.": "لا قراءات بعد.",
  "Price override": "تجاوز السعر",
  "Cable not found.": "لم يُعثر على الكابل.",
  "Configuration, pricing and status of this cable.":
    "إعداد وتسعير وحالة هذا الكابل.",
  "Pricing mode": "نمط التسعير",
  "Waived — excluded from billing": "معفى — مستثنى من الفوترة",
  "Billed monthly": "يُفوتر شهريًا",
  "Recent bills for this client": "أحدث فواتير هذا العميل",
  "No bills yet.": "لا فواتير بعد.",
  "TV Cable {code}": "كابل التلفاز {code}",
  "Switch {code}": "المفتاح {code}",
  "Back to network": "العودة إلى الشبكة",
  Previous: "السابق",
  "Switch details and history": "تفاصيل المفتاح وسجله",
  "Switch configuration": "إعدادات المفتاح",
  "Switch history": "سجل المفتاح",
  "Cable details and history": "تفاصيل الكابل وسجله",
  "Cable configuration": "إعدادات الكابل",
  "TV cable history": "سجل كابل التلفاز",
  "e.g. Cabinet maintenance visit": "مثل زيارة صيانة الخزنة",
  Zoom: "تكبير",
  "Show or hide": "إظهار أو إخفاء",
  "Not numbered yet — use “Assign bill numbers”":
    "بلا رقم بعد — استخدم «إسناد أرقام الفواتير»",
  fixed: "ثابت",
  percent: "نسبة",
  "Send a payment reminder to {audience} over WhatsApp. Placeholders like {placeholder} are filled per client.":
    "أرسل تذكير دفع إلى {audience} عبر واتساب. العناصر النائبة مثل {placeholder} تُملأ لكل عميل.",
  "Update the details. Only you (the creator) and admins can edit them.":
    "حدّث التفاصيل. أنت (المنشئ) والمديرون فقط يمكنكم تعديلها.",
  "Assign work to a team member. They'll see it on their board.":
    "أسند العمل لعضو من الفريق. ستظهر له في لوحته.",
  "Created by {name}": "أنشأها {name}",
  "Delete template": "حذف القالب",
  "Edit “{name}”": "تحرير «{name}»",
  "…": "…",
  "Delete this analysis": "حذف هذا التحليل",
  "Analysis deleted": "حُذف التحليل",

  "Cron Jobs": "المهام المجدولة",
  Job: "المهمة",
  "Background workers — status, logs and history.":
    "العمليات الخلفية — الحالة والسجل والتاريخ.",
  live: "مباشر",
  healthy: "سليمة",
  stale: "متوقفة",
  failing: "فاشلة",
  success: "نجحت",
  warnings: "تحذيرات",
  "Last run {ago} ago": "آخر تشغيل قبل {ago}",
  "No runs recorded yet": "لا عمليات مسجلة بعد",
  "Processing started": "بدأت المعالجة",
  "Recent runs": "آخر العمليات",
  "Latest {count} entries": "أحدث {count} سجل",
  "idle heartbeat every {min} min": "نبضة خامل كل {min} دقائق",
  "All jobs": "كل المهام",
  "All levels": "كل المستويات",
  "Search logs…": "ابحث في السجل…",
  "Purge all logs": "حذف كل السجلات",
  "Confirm purge": "تأكيد الحذف",
  "All logs deleted": "حُذفت كل السجلات",
  "Job log cleared": "سُجل المهمة مُفرّغ",
  "Deleted {count} logs. More remain; run again to continue.":
    "تم حذف {count} سجلًا. لا تزال هناك سجلات؛ أعد العملية للمتابعة.",
  "Deleted {count} logs before cleanup stopped. Run again to continue.":
    "تم حذف {count} سجلًا قبل توقف التنظيف. أعد العملية للمتابعة.",
  "Clear {job}": "تفريغ {job}",
  "No log entries match the current filters.":
    "لا سجلات تطابق الفلاتر الحالية.",
  Level: "المستوى",
  Message: "الرسالة",
  Duration: "المدة",
  "Delete this log": "حذف هذا السجل",
  "Log deleted": "حُذف السجل",
  "recent activity, no failures": "نشاط حديث بلا أخطاء",
  "no activity for {min}+ min": "لا نشاط لأكثر من {min} دقائق",
  "recent errors outnumber successes": "الأخطاء الحديثة أكثر من النجاحات",
  "Select type…": "اختر النوع…",
  "Switch type capacity must be a whole number between 1 and 1000":
    "يجب أن تكون سعة نوع المفتاح رقماً صحيحاً بين 1 و 1000",
  "Switch type fixed cost must be zero or more":
    "يجب أن تكون التكلفة الثابتة لنوع المفتاح صفراً أو أكثر",
  "Duplicate switch type: {label}": "نوع مفتاح مكرر: {label}",
  "Switch types": "أنواع المفاتيح",
  "The switch types your teams can pick from — add as many as you need. Each type has a capacity (amperes) and a wiring kind; the fixed cost is the monthly price charged for fixed-mode switches of this type.":
    "أنواع المفاتيح التي يمكن لفريقك الاختيار من بينها — أضف ما تحتاجه بلا حدود. لكل نوع سعة (أمبير) ونوع توصيل؛ والتكلفة الثابتة هي السعر الشهري للمفاتيح ذات الفوترة الثابتة من هذا النوع.",
  "No switch types yet — add your first one below.":
    "لا توجد أنواع مفاتيح بعد — أضف أول نوع أدناه.",
  "Capacity (A)": "السعة (أمبير)",
  Wiring: "التوصيل",
  Mono: "أحادي الطور",
  Triphase: "ثلاثي الأطوار",
  "Fixed cost": "التكلفة الثابتة",
  "Remove switch type {label}": "إزالة نوع المفتاح {label}",
  "Add switch type": "إضافة نوع مفتاح",
  "Types available on the Network page: {types}":
    "الأنواع المتوفرة في صفحة الشبكة: {types}",
  "Fixed-mode switches bill at their type's fixed cost above. The per-kWh rate applies to consumption switches.":
    "تُفوتر المفاتيح ذات الفوترة الثابتة بسعر نوعها الثابت أعلاه. وسعر الكيلوواط ساعة يُطبق على مفاتيح الاستهلاك.",
  "Image (optional)": "صورة (اختياري)",
  'Delete "{title}"? This also removes its image. This cannot be undone.':
    'حذف "{title}"؟ سيُحذف ملف الصورة المرتبط بها أيضاً. لا يمكن التراجع عن هذا الإجراء.',
  "Deleting…": "جارٍ الحذف…",
  "Search name, code, phone or address…":
    "ابحث بالاسم أو الرمز أو الهاتف أو العنوان…",
  "Due > 0": "مستحق > 0",
  "Remove image": "إزالة الصورة",
  Devices: "الأجهزة",
  Internet: "الإنترنت",
  "TV cables: {n}": "كابلات التلفاز: {n}",
  "Internet cables: {n}": "كابلات الإنترنت: {n}",
  "Main street, bldg 12": "الشارع الرئيسي، مبنى 12",
  "Switches: {n}": "المفاتيح: {n}",
  "Payment pending": "بانتظار الموافقة",
  Cancelled: "ملغاة",
  "Void all": "إلغاء الكل",
  "Voiding…": "جارٍ الإلغاء…",
  "Void all bills for {period}?": "إلغاء جميع فواتير {period}؟",
  "Bills without approved payments are voided and their amounts removed from client balances. Bills with approved payments are kept. Pending collections on voided bills are rejected. Regenerate the bills afterwards with “Generate bills”. This cannot be undone in one click.":
    "تُلغى الفواتير بدون مدفوعات معتمدة ويُخصم مبلغها من أرصدة العملاء. تُبقى الفواتير ذات المدفوعات المعتمدة. تُرفض التحصيلات المعلقة على الفواتير الملغاة. أعد إنشاء الفواتير بعد ذلك عبر «إنشاء الفواتير». لا يمكن التراجع بنقرة واحدة.",
  "Bills without any recorded collections are voided. Bills with pending or approved collections are kept. Regenerate afterwards with Generate bills. This cannot be undone in one click.":
    "تُلغى الفواتير التي لا تحتوي على تحصيلات مسجلة. وتُبقى الفواتير ذات التحصيلات المعلقة أو المعتمدة. أعد إنشاء الفواتير لاحقًا عبر إنشاء الفواتير. لا يمكن التراجع بنقرة واحدة.",
  "Voided bills for {period}: {parts}": "فواتير {period} الملغاة: {parts}",
  "{count} voided": "أُلغيت {count}",
  "Nothing to void for {period}": "لا شيء لإلغائه في {period}",
  "Failed to void bills": "فشل إلغاء الفواتير",
  "Void every bill of this month that has no approved payment":
    "إلغاء كل فواتير الشهر التي لا تملك مدفوعات معتمدة",
  "Void bills in this month without recorded collections":
    "إلغاء فواتير هذا الشهر التي لا تحتوي على تحصيلات مسجلة",
  "Print bill": "طباعة الفاتورة",
  "Overdue ageing": "أعمار الفواتير المتأخرة",
  "No overdue bills — collections are on track.":
    "لا فواتير متأخرة — التحصيل على المسار الصحيح.",
  "1–7 days": "1–7 أيام",
  "8–30 days": "8–30 يومًا",
  "31–60 days": "31–60 يومًا",
  "60+ days": "أكثر من 60 يومًا",
};

/** Translate an English UI string. Placeholders {x} are substituted. */
export function translate(
  lang: Lang,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const raw = lang === "ar" ? (AR[key] ?? key) : key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`));
}

export const LanguageContext = createContext<{
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  dir: "ltr" | "rtl";
}>({
  lang: "en",
  setLang: () => {},
  t: (k) => k,
  dir: "ltr",
});

export function useLanguage() {
  return useContext(LanguageContext);
}
