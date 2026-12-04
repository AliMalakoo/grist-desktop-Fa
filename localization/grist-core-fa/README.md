# لایهٔ فارسی vendored

این پوشه یک **عکس ادغام‌شده (integrated snapshot)** از لایهٔ فارسی مخزن
[`AliMalakoo/grist-core-fa`](https://github.com/AliMalakoo/grist-core-fa) است که همراه
Grist Desktop فارسی توزیع می‌شود. build دسکتاپ نباید برای دسترسی به آن به شبکه نیاز
داشته باشد؛ به همین دلیل فایل‌ها اینجا نگه داشته شده‌اند.

| مسیر | معنی |
| --- | --- |
| `REVISION` | commit لایه در مخزن `grist-core-fa` که این عکس از آن گرفته شده (`32d99c2`) |
| `UPSTREAM.lock` | نسخهٔ `grist-core` که لایه روی آن ساخته شده (`6346baff`، master پس از v1.7.22) |
| `overlay/` | ۵۷۸ فایل نهایی لایه (۴۸۸ فایل جدید + ۹۰ فایل دست‌خورده)، شامل ۵ فونت وزیرمتن و ویجت‌های Grist در `plugins/grist-widgets/` |
| `patch/` | همان ۹۰ تغییر به‌صورت patch، به‌همراه فهرست فایل‌ها |
| `LICENSE.txt` | مجوز `grist-core` (Apache-2.0)؛ مجوز فونت‌ها در `overlay/static/fonts/vazirmatn/LICENSE` است |

`scripts/apply-persian.js` این عکس را روی submodule `core` اعمال می‌کند. ترتیب کار:

1. بررسی اینکه `core` دقیقاً روی commit ثبت‌شده در دسکتاپ است و فایل‌های مربوطه تمیزند.
2. `git apply` روی `patch/fa-modified.patch` و کپی ۴۸۸ فایل جدید از `overlay/`
   (از جمله فونت‌های woff2 و کاتالوگ ویجت‌ها).
3. افزودن قلاب‌های مخصوص دسکتاپ: زبان پیش‌فرض `fa` داخل Electron و قرار دادن
   `"Vazirmatn"` در ابتدای دو پشتهٔ فونت تم.
4. بررسی اینکه نتیجهٔ نهایی با `overlay/` می‌خواند (متن‌ها مستقل از CRLF/LF، فونت‌ها
   بایت‌به‌بایت) و نوشتن فایل وضعیت `core/.grist-desktop-fa-state.json`.

پس از `yarn run setup` می‌توانید با `node scripts/apply-persian.js --check` هر زمان
بررسی کنید که درخت آماده‌شده هنوز دست‌نخورده و کامل است.

## منبع و ادغام شاخه‌ها

`REVISION` آخرین commit بررسی‌شده یعنی `72dcb30` را ثبت می‌کند، نه یک کپی ساده از آن شاخه.
`SOURCES.json` هر سه commit منبع (`72dcb30`، `e6605bb` و `0675a35`) و پایهٔ مشترک `e799de0`
را ثبت کرده است. شاخهٔ تازه از همان پایهٔ مشترک منشعب شده و تنها ۳۳ فایل دارد؛ بسیاری از
امکانات شاخه‌های قبلی (ریال/تومان، NumberParse، GridView، PagePanels، پنل ناوبری، کاتالوگ
ویجت‌ها، JalaliCalendar، ستون Time، ویرایشگر تاریخ تایپی، فرمول‌های Python، فونت) در آن
نیستند و عمداً حفظ شده‌اند.

هر ۳۳ فایل شاخهٔ تازه سه‌طرفه ادغام شده‌اند: ۱۰ فایل که در عکس قبلی نبودند (`popupClamp.ts`،
`CalendarConfigModal.ts`، `GridViewMenusDateHelpers.ts`، `imports.js`، `build.sh`،
`functions/__init__.py`، `functions/jalali.py`، `test_functions.py`،
`test/client/ui/GridViewMenusDateHelpers.ts` و `.gitignore`)، ۱۰ فایل که با لایهٔ قبلی
ادغام شدند (`CalendarSource`، `CalendarView`، `CalendarWrapper`، `JalaliDatePicker`،
`ColorSelect`، `DateEditor`، `app/common/jalali.ts`، localeهای en/fa و
`test/common/jalali.ts`) و ۱۳ فایل که نسبت به عکس قبلی تغییری نداشتند.

کاتالوگ SDK تازه در همان plugin قدیمی `grist-widgets` ادغام شده تا شناسه و URL اسناد قدیمی
نشکند. مسیرهای `<slug>/v0/` ثابت مانده‌اند و نسخه‌های immutable منبع در `SOURCES.json`
هستند. دو ویجت جدید map/mail-merge اضافه و gantt تازه شده؛ chart-builder و record-selector
تکراری عمداً حذف مانده‌اند. کاتالوگ ۴۰ ویجت یکتا دارد، نه دو کاتالوگ با مدخل‌های تکراری.
تغییرات README/compose/CI مخصوص Docker به این پروژهٔ Electron منتقل نشده‌اند.

آزمون‌های مخصوص ادغام: `scripts/check-persian-release.js` (بدون وابستگی)،
`test/common/persianCurrency.ts` در overlay، آزمون origin در sendAppPage،
`test/client/ui/GridViewMenusDateHelpers.ts` (پیش‌نمایش‌های منوی Date helpers در برابر
توابع واقعی sandbox؛ برای اجرا به یک DOM نیاز دارد)، doctestهای `functions/jalali.py` در
`sandbox/grist/test_functions.py` و آزمون گالری و سرو ویجت‌ها در
`test/electron/Smoke.test.js`.

## تفاوت آگاهانه با مخزن لایه

یک تغییر کوچک، مخصوص دسکتاپ، روی `overlay/app/client/widgets/DateTextBox.js` (و patch
مربوط) اعمال شده است: ردیف «تقویم» در پنل تنظیمات ستون تاریخ فقط وقتی رندر می‌شود که
رابط راست‌به‌چپ باشد یا سند روی تقویم جلالی باشد. بدون این شرط، آن ردیف در رابط انگلیسی
هم ارتفاع پنل را عوض می‌کرد و آزمون‌های مرورگری بالادستی (`MultiColumn1/3`) را می‌شکست.
منطق تقویم جلالی و گزینهٔ per-column دست‌نخورده است.

دومین تفاوت، در `overlay/app/client/components/GridView.ts` است: در لایه،
`_mouseFlowX()` (فاصله از لبهٔ شروعِ جهت) به `getMousePosCol()` داده می‌شد، در حالی
که این تابع مختصات را نسبت به مستطیل `corner` (مختصات صفحه) می‌سنجد. چون پنل چپ سند
عرض دارد، نتیجه برای ستون‌های بعد از اولی جابه‌جا می‌شد و انتخاب چندستونی (کشیدن روی
سرستون‌ها) در رابط انگلیسی از کار می‌افتاد. اکنون `getMousePosCol()` مثل بالادست
`event.pageX` می‌گیرد؛ `_mouseFlowX()` فقط برای جای‌گذاری نشانگرهای کشیدن استفاده
می‌شود.

سومین تفاوت، در `overlay/app/client/widgets/UserType.ts` است: چینش پیش‌فرض تازهٔ لایه
(متن/Choice راست‌چین، عدد/تاریخ/ساعت وسط‌چین) با `isRtlInterface()` دروازه‌بندی شده است.
نوع تازهٔ `Time` هم وسط‌چین در RTL و چپ‌چین در LTR است. در
رابط انگلیسی همان پیش‌فرض‌های بالادست می‌مانند؛ وگرنه پنل چندستونی برای ستون‌هایی با
پیش‌فرض یکسان، یک چینش را «انتخاب‌شده» نشان می‌داد و آزمون‌های `MultiColumn1/3` شکست
می‌خوردند.

چهارمین تفاوت، در `overlay/app/client/models/ColumnACIndexes.ts` است: ترتیب گزینه‌های
دراپ‌داون Reference بر اساس `manualSort` جدول مبدأ فقط در رابط راست‌به‌چپ اعمال می‌شود.
در رابط انگلیسی، ترتیب الفبایی/بهترین‌تطابق بالادست می‌ماند تا آزمون‌های
`ReferenceColumns` و `ReferenceList` دست‌نخورده بمانند.

پنجمین تفاوت، در `overlay/app/client/components/JalaliCalendar.ts` است: موتور تقویم جلالی
دسکتاپ در شاخهٔ تازهٔ لایه وجود ندارد. برای هم‌رفتاری با `CalendarWrapper.ts` در `32d99c2`،
نمای روز و هفته در تقویم جلالی نیز فقط‌نمایشی است (ساخت با درگ یا دابل‌کلیک فقط در نمای
ماه؛ کلیک و دابل‌کلیک روی رویدادهای موجود همچنان انتخاب و باز کردن رکورد را انجام می‌دهد)،
شبکهٔ ساعتی ۰ تا ۲۴ همیشه رسم می‌شود، روی ساعت ۷ باز می‌شود و موقعیت اسکرول میان بازترسیم‌ها
حفظ می‌شود.

ششمین تفاوت، در `overlay/buildtools/build.sh` است: کپی واقعی استایل‌شیت‌های کاتکس و تقویم
بسته‌ها را نخست در `node_modules` و سپس در `../node_modules` می‌جوید، چون build دسکتاپ از
داخل workspace اجرا می‌شود و وابستگی‌ها در ریشهٔ مخزن hoisted هستند.

هفتمین تفاوت: فایل `test/nbrowser/CalendarView.ts` مطابق نسخهٔ بالادستی core و رفتار
«ساخت فقط در نمای ماه» در `32d99c2` به‌روز نگه داشته شده است.

و در نسخهٔ ۰.۱۲.۰، تغییرات `32d99c2` (`AnchoredPopup.ts`، `ColorSelect.ts`، `DateEditor.ts`،
`JalaliDatePicker.ts`، `CalendarConfigModal.ts`، `CalendarWrapper.ts`) با اولویت کامل بر
ویرایش‌های متعارض پیشین (از جمله حذف `popupClamp.ts` و فیلدهای سفارشی قدیمی
`CalendarConfigModal.ts`) اعمال شده‌اند.

## به‌روزرسانی لایه

با هر نسخهٔ تازهٔ `grist-core-fa`:

1. ابتدا همهٔ شاخه‌های مخزن لایه و `SOURCES.json` را مقایسه کنید. تغییرات هر شاخه را
   سه‌طرفه ادغام کنید؛ جایگزینی مستقیم overlay مجاز نیست چون امکانات شاخهٔ دیگر را حذف می‌کند.
   سپس فهرست‌ها و patch را نسبت به core قفل‌شده بازتولید و `REVISION`/`SOURCES.json` را به‌روز کنید.
2. اگر `UPSTREAM.lock` عوض شده، commit مربوط به submodule `core` در دسکتاپ هم باید همان
   نسخه را بگیرد و `ext/` دوباره تست شود.
3. `core` را به نسخهٔ تمیز برگردانید (بدون پاک‌کردن `node_modules`) و
   `yarn run setup && yarn run build` را اجرا کنید.
4. `node scripts/apply-persian.js --check` باید سبز شود و آزمون‌های جلالی و
   `sendAppPage` هم باید پاس شوند.
