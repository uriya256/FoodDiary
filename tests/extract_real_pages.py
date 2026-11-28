# Real product pages (their text and tables as the sites serve them, November 2026), read by the app's extract.js.
import asyncio, json, sys
from playwright.async_api import async_playwright
CODE = open('' + __import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..', 'app', 'src', 'main', 'assets', 'www', 'extract.js') + '').read()
def L(text):  # every line a block, like the page's own layout
    return ''.join('<div>%s</div>' % l.strip() for l in text.strip().split('\n') if l.strip())
def T(rows, head=True):
    out = '<table>'
    for i, r in enumerate(rows):
        tag = 'th' if head and i == 0 else 'td'
        out += '<tr>' + ''.join('<%s>%s</%s>' % (tag, c, tag) for c in r) + '</tr>'
    return out + '</table>'
PAGES = {
 # tnuva.co.il: headings, each value under its heading; then a detailed list
 'tnuva cottage olives': ('<h1>קוטג\' תנובה עם זיתים 5% שומן 250 ג\'</h1><h2>ערכים תזונתיים</h2>' + L('''ל- 100 גרם
אנרגיה
93.00 קלוריות
חלבונים
10.40 גרם
פחמימות
1.60 גרם
שומנים
5.00 גרם
נתרן
400.00 מ"ג
סידן
90.00 מ"ג
מידע כללי
ארץ ייצור : ישראל''') + '<h3>רשימת ערכים תזונתיים מפורטת ל 100 גרם</h3>' + L('''<b>אנרגיה:</b>: 93.00 קלוריות
<b>סך השומנים:</b>: 5.00 גרם
מתוכם:
<b>חומצת שומן:</b>: 2.90 גרם
<b>שומן טרנס:</b>: 0.50 גרם
<b>כולסטרול:</b>: 11.10 מ"ג
<b>נתרן:</b>: 400.00 מ"ג
<b>סך הפחמימות:</b>: 1.60 גרם
מתוכם:
<b>סוכר:</b>: 1.60 גרם'''), dict(k=93, p=10.4, c=1.6, f=5)),
 # tnuva.co.il/products/.../pireus: label, value and unit each on its own line; the pack weight comes first
 'tnuva piraeus 5%': ('<h1>פיראוס חמד 5%</h1><h3>ערכים תזונתיים</h3>' + L('''משקל
250
גרם
כשרות
בד"צ ועדת מהדרין
סימון תזונתי ב- 100 גרם
אנרגיה:
<b>149</b>
<b>קלוריות</b>
סך השומנים:
5
גרם
<b>3</b>
<b>גרם</b>
חומצות שומן טרנס:
פחות מ-0.5
גרם
כולסטרול:
15
מ"ג
נתרן:
<b>1050</b>
<b>מ"ג</b>
סך הפחמימות:
2.9
גרם
מתוכן:
סוכרים:
<b>2.9</b>
<b>גרם</b>
כפיות סוכר:
<b>0.75</b>
<b>כפית</b>
חלבונים:
<b>23</b>
<b>גרם</b>
סידן:
695
מ"ג'''), dict(k=149, p=23, c=2.9, f=5)),
 # osem-nestle.co.il: no "100" header; per 100 g first, then per pack. Energy is written "534 גרם" on the site.
 'osem bamba 60g (list)': ('<h1>חטיף במבה קלאסית</h1><ul><li>ללא צבעי מאכל</li><li>ללא גלוטן</li><li>המלצה לגודל מנה: 25 גרם, שקית</li></ul><h2>טוב לדעת</h2><p>חטיף במבה מכיל 54% בוטנים ומועשר בוויטמינים וברזל.</p><h2>ערכים תזונתיים</h2><ul>' + ''.join('<li>%s</li>' % x for x in ['נתרן 390 מ״ג 234', 'סוכרים 3.5 גרם 2.1', 'שומנים 30 גרם 18', 'פחמימות 49 גרם 29.4', 'חלבונים 17 גרם 10.2', 'אנרגיה 534 גרם 320']) + '</ul><h2>רשימת מרכיבים</h2><p>בוטנים טחונים (54%), גריסי תירס, שמן חמניות, מלח</p>', dict(k=534, p=17, c=49, f=30, g=25)),
 'osem bamba airy (blocks)': ('<h1>חטיף במבה אוורירית</h1><ul><li>המלצה לגודל מנה: 25 גרם</li></ul><p>בוטנים מכילים רכיבים תזונתיים חשובים כגון חלבון.</p><p>חטיף במבה אוורירית מכיל 53% בוטנים.</p><h2>ערכים תזונתיים</h2>' + L('''<h3>נתרן</h3>
400 מ״ג
320
<h3>סוכרים</h3>
3.5 גרם
2.8
<h3>שומנים</h3>
32 גרם
25.6
<h3>פחמימות</h3>
40 גרם
32
<h3>חלבונים</h3>
20 גרם
16
<h3>אנרגיה</h3>
528 גרם
422''') + '<h2>רשימת מרכיבים</h2><p>בוטנים טחונים (53%), גריסי תירס, קמח בוטנים (8%)</p>', dict(k=528, p=20, c=40, f=32)),
 'osem bamba filled (red label text first)': ('<h1>במבה במילוי קרם פתיבר 60 גרם</h1><h4>מדוע מוצר זה מסומן בתוית אדומה?</h4><p>במבה במילוי קרם בטעם פתי בר מסומנת בתווית אדומה מכיוון שהיא מכילה 26.6 גרם סוכר ו5.7 גרם שומן רווי ב-100 גרם.</p><h2>ערכים תזונתיים</h2>' + L('''<h3>נתרן</h3>
190 מ״ג
<h3>סוכרים</h3>
26.6 גרם
<h3>שומנים</h3>
27.8 גרם
<h3>פחמימות</h3>
61 גרם
<h3>חלבונים</h3>
9.2 גרם
<h3>אנרגיה</h3>
531 גרם'''), dict(k=531, p=9.2, c=61, f=27.8)),
 # tara.co.il: the unit in brackets inside the label
 'tara choco 250': ('<h1>שוקו -250 מ"ל</h1><a>לערכים תזונתיים</a>' + L('''סימון תזונתי ל100 גרם
אנרגיה (קלוריות) 46
שומנים (גרם) 1.5
נתרן (מ"ג) 60
סך הפחמימות (גרם), מתוכן: 4.7
סוכרים (גרם) 4.5
כפיות סוכר 1
חלבונים (גרם) 3.3
ויטמין D (מק"ג) 2
סידן (מ"ג) 160''') + '<p><b>רכיבים:</b> חלב מפוסטר (92%), מים, קקאו</p>', dict(k=46, p=3.3, c=4.7, f=1.5)),
 'tara cream 32% (dev layout)': ('<h1>שמנת מתוקה להקצפה</h1><h2>32% שומן</h2><ul>' + ''.join('<li>%s</li>' % x for x in ['אנרגיה (קלוריות) · 324', 'סך השומנים (גרם) מתוכם · 32', 'חומצות שומן רוויות (גרם) · 19', 'חומצת שומן טראנס (גרם) · 0.8', 'כולסטרול (מ"ג) · 96', 'נתרן (מ"ג) · 30', 'סך הפחמימות (גרם) מתוכן · 4.7', 'סוכרים (גרם) · 4.7', 'כפיות סוכר · 1.25', 'סיבים תזונתיים (גרם) · 4.5', 'חלבונים (גרם) · 2']) + '</ul>', dict(k=324, p=2, c=4.7, f=32)),
 # angel.co.il: label and value on separate lines, some values missing
 'angel ahid': ('<h1>לחם אחיד פרוס</h1><p>משקל: 900 גרם</p><p>לחם אחיד בפיקוח, מקמח כהה ללא תוספת סוכר.</p>' + L('''סימון תזונתי ב- 100 גרם
אנרגיה (קלוריות)
240
סך השומנים (גרם)
1.7
מתוכם
חומצות שומן רוויות (גרם)
חומצות שומן טראנס (גרם)
כולסטרול (מ"ג)
נתרן (מ"ג)
384
סך הפחמימות (גרם)
45.1
מתוכן
סוכרים (גרם)
2.1
כפיות סוכר
0.5
סיבים תזונתיים (גרם)
3.9
חלבונים (גרם)
9.2
* כ - קלוריות בממוצע לפרוסה'''), dict(k=240, p=9.2, c=45.1, f=1.7)),
 # berman.co.il: "about 99 kcal in a slice" comes before the values
 'berman sunflower': ('<h1>לחם חמניות</h1><p>לחם פרוס מקמח שיפון מלא בתוספת גרעיני חמניות. עשוי מ-100% קמח שיפון מלא ומועשר במחמצת שיפון, בעלת יתרונות תזונתיים רבים.</p><p><b>כ-99 קלוריות בפרוסה</b></p><ul><li>שיפון מלא 100%</li></ul><ul><li><b>אנרגיה (קלוריות)</b>: 336</li><li><b>סך השומנים (גר\')</b>: 14.9</li></ul><p>מתוכם: חומצות שומן רוויות (גר\') 2.0 חומצות שומן טראנס (גר\') פחות מ-0.5 כולסטרול (מ"ג) 0</p><ul><li><b>נתרן (מ"ג)</b>: 357</li><li><b>סך הפחמימות (גר\')</b>: 30.9</li></ul><p>מתוכן: סוכרים (גר\') 4.0 כפיות סוכר 1.0</p><ul><li><b>סיבים תזונתיים (גר׳)</b>: 6.9</li><li><b>חלבונים (גר\')</b>: 16.0</li></ul><h2>ערכים תזונתיים ב-100 גרם מזון</h2>', dict(k=336, p=16, c=30.9, f=14.9)),
 # mcdonalds.co.il: the 100 g column first, then per portion; a second table of daily percentages
 'mcdonalds egg mcmuffin': ('<h1>Egg McMuffin</h1><p><b>Egg McMuffin</b> 153 גרם, 315 קלוריות</p><p>ערכים תזונתיים</p><p>% מקצובה יומית</p>' + T([['', 'ל-100 גרם', 'למנה'], ['אנרגיה (קל׳)', '206', '315'], ['שומנים (גרם)', '9.4', '14.3'], ['חומצות שומן רוויות (גרם)', '3.8', '5.8'], ['חומצות שומן טראנס (גרם)', '0.1', '0.1'], ['כולסטרול (מ"ג)', '164', '250'], ['נתרן (מ״ג)', '404', '616'], ['פחמימות (גרם)', '19', '29'], ['סוכרים (גרם)', '0', '0'], ['כפיות סוכר', '0', '0'], ['חלבונים (גרם)', '10', '15'], ['% שומנים', '9.4%', '9.4%'], ['מתוכם % שומ רווי', '3.8%', '3.8%']]) + T([['', 'למנה', '% מקצובה יומית / גברים ונערים 2500 קל׳', '% מקצובה יומית / נשים וילדים 1800 קל׳'], ['אנרגיה', '315 קל׳', '13%', '18%'], ['שומנים', '14.3 גרם', '17%', '24%'], ['פחמימות', '29 גרם', '9%', '13%'], ['חלבונים', '15 גרם', '12%', '17%']]), dict(k=206, p=10, c=19, f=9.4)),
 # mcdonalds.co.il meal page: only "per portion with a drink", no weight. Must NOT be taken as per 100 g.
 'mcdonalds meal (per portion only)': ('<h1>ארוחת דאבל ביג מק</h1><p><b>צ\'יפס רגיל</b> 100 גרם, 294 קלוריות</p><p><b>סה"כ אנרגיה: 815 קלוריות</b></p><p>ערכים תזונתיים</p>' + T([['', 'למנה כולל שתייה', '% מקצובה יומית / גברים ונערים 2500 קל׳ כולל שתייה', '% מקצובה יומית / נשים וילדים 1800 קל׳ כולל שתייה'], ['אנרגיה', '815 קל׳', '33%', '45%'], ['שומנים', '35.6 גרם', '43%', '59%'], ['חומצות שומן רוויות', '7.5 גרם', '27%', '38%'], ['נתרן', '1123 מ״ג', '49%', '49%'], ['פחמימות', '74 גרם', '24%', '33%'], ['חלבונים', '47 גרם', '38%', '52%']]), None),
 # kelloggs.co.uk: per-serving tiles first; in the table the kcal sits in a row without a label
 'kelloggs corn flakes': ('<h1>Kellogg\'s Corn Flakes</h1><p>Toasted flakes of golden corn.</p>' + L('''Energy
481kJ 113kcal
6%
Fat
0.3g
0.4%
Saturates
0.1g
%
Sugars
2.4g
3%
Salt
0.34g
6%
Per 100g: 1604 kJ /378 kcal''') + T([['', 'per 100g', '(%RI*)', 'per 30g', '(%RI*)'], ['ENERGY', '1604kJ', '', '481kJ', '(6)'], ['', '378kcal', '', '113kcal', '(6)'], ['FAT', '0.9g', '', '0.3g', '(0.4)'], ['of which saturates', '0.2g', '', '0.1g', '(1)'], ['CARBOHYDRATE', '84g', '', '25g', '(10)'], ['of which are sugars', '8.0g', '', '2.4g', '(3)'], ['FIBRE', '3.0g', '', '0.9g', ''], ['PROTEIN', '7.0g', '', '2.1g', '(4)'], ['SALT', '1.1g', '', '0.34g', '(6)']]), dict(k=378, p=7, c=84, f=0.9)),
 # tesco.com
 'tesco kelloggs 1kg': ('<h1>Kellogg\'s Corn Flakes Breakfast Cereal 1kg</h1><h2>Ingredients</h2><h3>Nutrition information</h3>' + T([['Typical Values', '/100g', 'NRV^', '/30g', 'NRV^'], ['Energy', '1604 kJ', '', '481 kJ', ''], ['-', '378 kcal', '', '113 kcal', ''], ['Fat', '0.9 g', '', '0.3 g', ''], ['of which saturates', '0.2 g', '', '0.1 g', ''], ['Carbohydrate', '84 g', '', '25 g', ''], ['of which sugars', '8.0 g', '', '2.4 g', ''], ['Fibre', '3.0 g', '', '0.9 g', ''], ['Protein', '7.0 g', '', '2.1 g', ''], ['Salt', '1.1 g', '', '0.34 g', '']]), dict(k=378, p=7, c=84, f=0.9)),
 'tesco clusters': ('<h1>Tesco 8 Cornflake Clusters</h1>' + L('''<b>Energy</b>: 195kJ 46kcal; 2%of an adult reference intake
<b>Fat</b>: 1.7g; medium 2%of an adult reference intake
<b>Saturates</b>: 1.0g; high 5%of an adult reference intake
<b>Sugars</b>: 3.4g; high 4%of an adult reference intake
of an adult reference intake^*
Typical values per 100g: Energy 1947kJ / 463kcal''') + '<h2>Ingredients</h2><h3>Nutrition information</h3>' + T([['Typical Values', 'Per 100g', 'One cluster (10g)'], ['Energy', '1947kJ / 463kcal', '195kJ / 46kcal'], ['Fat', '16.8g', '1.7g'], ['Saturates', '10.2g', '1.0g'], ['Carbohydrate', '69.7g', '7.0g'], ['Sugars', '34.3g', '3.4g'], ['Fibre', '2.0g', '0.2g'], ['Protein', '7.3g', '0.7g'], ['Salt', '0.51g', '0.05g']]), dict(k=463, p=7.3, c=69.7, f=16.8)),
 'tesco cofresh (kcal in a "-" row, 100g contains)': ('<h1>Cofresh Corn Flake Mix 325G</h1><p>An average 28g serving contains:</p>' + L('''<b>Energy</b>: 636kJ 152kcal; 8.00%of an adult reference intake
<b>Fat</b>: 8.7g; -12.00%of an adult reference intake
Typical values per 100g: Energy 2273kJ''') + '<h3>Nutrition information</h3>' + T([['Typical Values', '100g contains'], ['Energy', '2273kJ'], ['-', '543kcal'], ['Fat', '31.0g'], ['Of which saturates', '5.0g'], ['Carbohydrates', '55.0g'], ['Of which sugars', '7.0g'], ['Fibre', '7.0g'], ['Protein', '9.0g']]), dict(k=543, p=9, c=55, f=31)),
 # openfoodfacts.org: score lines first, then the table with a "compared to" column
 'openfoodfacts nutella 600g': ('<h1>Nutella – 600g</h1><h2>Health</h2><h3>Nutrition</h3>' + L('''Sugar 15/15 points (56.3g) A high consumption of sugar can cause weight gain and tooth decay.
Saturated fat 10/10 points (10.6g) A high consumption of fat, especially saturated fats, can raise cholesterol.
Salt 0/20 points (0.11g)
Nutrition facts''') + T([['Nutrition facts', 'As sold for 100 g / 100 ml', 'Compared to: Cocoa and hazelnuts spreads'], ['Energy', '2252 kJ (539 kcal)', '2,279.844 kj (547 kcal) (-1%)'], ['Fat', '30.9 g', '34.225 g (-10%)'], ['Saturated fat', '10.6 g', '7.173 g (+48%)'], ['Carbohydrates', '57.2 g', '51.303 g (+11%)'], ['Sugars', '56.3 g', '46.444 g (+21%)'], ['Fiber', '3 g', '4.003 g (-25%)'], ['Proteins', '6.3 g', '6.554 g (-4%)'], ['Salt', '0.11 g', '0.105 g (+4%)']]) + '<p><b>Serving size:</b> 15g</p>', dict(k=539, p=6.3, c=57.2, f=30.9)),
 # tivall.co.il: the name, then the value per 100 g, then per unit, each on its own line
 'tivall corn schnitzel': ('<h1>שניצל תירס</h1><p>יחידה אחת של שניצל תירס מכילה כ-55% תירס</p><h2>Product details</h2><h3>מרכיבים</h3><p>גרעיני תירס 62%, מים, פירורי לחם, שמן צמחי ,חלבון חיטה, חלבון ביצה</p><h3>מידע תזונתי</h3>' + L("""סימון תזונתי
ל - 100 גרם
ל - 100 גרם
אנרגיה (קלוריות)
206
171
סך השומנים (ג')
8.8
7.3
מתוכם: חומצות שומן רוויות (ג')
0.8
0.6
מתוכם: חומצות שומן טראנס
פחות מ-0.5
פחות מ-0.5
כולסטרול
0
0
נתרן (מ"ג)
340
282
סך הפחמימות (ג')
22.7
18.8
מתוכן: סוכרים (ג')
3.5
2.9
סיבים תזונתיים (ג')
3.5
2.9
חלבונים (ג')
7.5
6.2"""), dict(k=206, p=7.5, c=22.7, f=8.8)),
 'tivall 99 kcal (name has a number; ingredients name proteins)': ('<h1>שניצל תירס 99 קלוריות</h1><p>שניצל התירס 99 קלוריות שלנו מבוסס על גרעיני תירס, חלבון סויה וחיטה, והוא מקור מצוין לסיבים תזונתיים.</p><h3>מרכיבים</h3><p>תירס (39%), מים, קמח חיטה, שמן קנולה, חלבון ביצה, מלח, סוכר, חלבון סויה, שמן חמניות</p><h3>מידע תזונתי</h3>' + L("""סימון תזונתי
ל - 100 גרם
אנרגיה (קלוריות)
158
99
סך השומנים (ג')
7.2
4.5
מתוכם: חומצות שומן רוויות (ג')
0.9
0.6
סך הפחמימות (ג')
16.5
10.4
מתוכן: סוכרים (ג')
1.9
1.2
חלבונים (ג')
4
2.5"""), dict(k=158, p=4, c=16.5, f=7.2)),
 # oftov.co.il: "100 גרם" is also in the product's name
 'oftov schnitzel': ('<h1>שניצל 100 גרם נתח שלם ציפוי מעודן</h1><p>דף הבית » מוצרים » שניצל 100 גרם נתח שלם ציפוי מעודן</p><p>9 ק"ג</p><h4>ערכים תזונתיים ל- 100 גרם</h4>' + L("""אנרגיה (קל') 171
חלבון (גר') 16
פחמימות (גר') 10
סיבים תזונתיים (גר') 2
נתרן (מ"ג) 450
שומן (גר') 7
מתוכם שומן רווי (גר') 2.3
שומן טראנס 0.5>
כולסטרול (מ"ג) 25"""), dict(k=171, p=16, c=10, f=7)),
 # questnutrition.com: an American label, per bar of 60 g; marketing numbers before it
 'quest smores (US label)': ("<p>S'Mores Protein Bars; 21g protein*, 4g net carbs*, 1g sugar*</p><h1>S'Mores Protein Bars</h1><p><b>Product Nutrition Facts Table</b></p>" + L("""Nutrition Facts
Serving size: 1 bar (60g)
12 servings per container
<b>Amount per serving</b>""") + '<ul><li><b>Calories</b>: 190</li></ul><ul>' + ''.join('<li>%s</li>' % x for x in ['<b>Total Fat</b>: 7g · 9%', '<b>Saturated Fat</b>: 2.5g · 13%', '<b>Trans Fat</b>: 0g', '<b>Cholesterol</b>: 5mg · 2%', '<b>Sodium</b>: 230mg · 10%', '<b>Total Carbohydrate</b>: 23g · 8%', '<b>Dietary Fiber</b>: 12g · 43%', '<b>Total Sugars</b>: 1g', 'Includes 0g Added Sugars · 0g · 0%', '<b>Sugar Alcohols</b>: 7g', '<b>Protein</b>: 21g · 42%']) + '</ul>', dict(k=316.7, p=35, c=38.3, f=11.7, g=60)),
 # shop.barebells.com: an American label, 55 g; the value and the daily percent stuck together ("8g10%")
 'barebells peanut butter (US label)': ('<h1>Barebells Peanut Butter</h1><p>20g Protein</p><p>No Added Sugar*</p><h2>Information</h2><p>No added sugar and packed with 20 grams of protein to keep you satiated and satisfied.</p><p>Nutrition Facts</p>' + L("""<b>Nutrition Facts</b> <b>Serving size 55 g</b>
<b>Amount per serving</b>
<b>Calories</b> <b>210</b>
<b>% Daily Value*</b>
<b>Total Fat</b> 8g<b>10%</b>
Saturated Fat 3.5g<b>18%</b>
<i>Trans</i> Fat 0g
<b>Cholesterol</b> 10mg<b>3%</b>
<b>Sodium</b> 210mg<b>9%</b>
<b>Total Carbohydrate</b> 20g<b>7%</b>
Dietary Fiber 3g<b>11%</b>
Total Sugars 2g
Includes 0g Added Sugars<b>0%</b>
Sugar Alcohol 9g
<b>Protein</b> 20g<b>38%</b>"""), dict(k=381.8, p=36.4, c=36.4, f=14.5, g=55)),
}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox'])
        pg = await b.new_page(); bad = 0
        for name, (html, want) in PAGES.items():
            await pg.set_content('<html dir="rtl"><body>' + html + '</body></html>')
            r = json.loads(await pg.evaluate(CODE))
            ok = (want is None and not r['ok']) or (want is not None and r['ok'] and all(abs((r.get(k) if r.get(k) is not None else -1) - v) < 0.06 for k, v in want.items()))
            bad += 0 if ok else 1
            print('PASS' if ok else 'FAIL', name, '| got', {k: r.get(k) for k in ('k','p','c','f','g','per','ok')}, '' if ok else '| want ' + str(want))
        print('failed:', bad, 'of', len(PAGES))
        await b.close()
asyncio.run(main())
