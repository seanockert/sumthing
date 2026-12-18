# Sumthing

A notepad for quick math. Too much for a calculator, too little for a spreadsheet? Just type. Mix math, conversions, currencies, and notes in plain text — answers appear as you go.

No AI. Works offline. Share via URL.

[Demo here](https://sumthing.seanockert.com)

<a href="https://sumthing.seanockert.com"><img width="1200" height="640" alt="cover" src="https://github.com/user-attachments/assets/83fb304d-3033-4255-a11d-02f96dc5156b" /></a>


### Example

```
days = 15

food: $12 * days          // $180
transport: $3.50 * days   // $52.50

sum                        // $232.50
```

---

## Arithmetic

Standard math with natural language alternatives.

```
5 + 3
10 minus 5
5 * 3          // or 5 × 3, 5 x 3, 5 times 3
20 / 4         // or 20 ÷ 4, divided by, divided
2 ^ 10
(5 + 3) * 2
100 and 50     // addition
100 without 10 // subtraction
-5 + 3         // negative numbers
```

## Numbers

```
100
3.14
1,000,000      // comma-separated
1,250.75       // commas with decimals
50K            // 50,000 (K suffix)
$100K          // $100,000
1e6            // 1,000,000 (scientific notation)
2.5e-3         // 0.0025
2 million      // 2,000,000
$1.5 billion   // $1,500,000,000
$2M            // $2,000,000 (capital M, lowercase m is metres)
```

Scale words: `thousand`, `million`, `billion`, `trillion`, `M` and `bn`.
They work wherever the `K` suffix works.

## Functions

```
sqrt(16)       // 4
round(3.5)     // 4
floor($4.7)    // $4.00
ceil(2.1 km)   // 3 km
abs(-5)        // 5
log(1000)      // 3 (base 10)
ln(e)          // 1
10 mod 3       // 1
pi * 2         // 6.28
```

`round`, `floor`, `ceil` and `abs` keep units and currency.
`sqrt`, `log` and `ln` need a plain number.
`pi` and `e` are constants, used only when you have not defined a variable with that name.

## Currency

Symbols, prefixed symbols, and currency codes all work.

```
$100 + $50
€200 * 3
£500 - 10%
$50K + $25K
100 USD + 50 EUR
1000 JPY
¥1000 + ₹500
```

**Symbols:** `$`, `€`, `£`, `¥`, `₹`, `₩`, `฿`, and the prefixed dollars
`AU$`/`A$`, `US$`, `NZ$`, `CA$`/`C$`, `HK$`, `S$`, `MX$`, `R$`, plus `CN¥`.

### Which dollar is `$`?

A bare `$` is your own currency, from your timezone (falling back to browser
language). In Sydney `$100` is A$100; in New York it's US$100. Same for `¥`,
which is yen unless you're in China. If your currency doesn't use the symbol —
kronor, say — `$` stays US dollars.

To be explicit, name it. Both of these are AUD:

```
AU$100 in JPY
$100 AUD in JPY
```

Other currencies keep their qualifier so a conversion can't be misread as local
money: `100 USD` shows as `US$100.00`.

Guessed wrong? Some browsers (Brave, Tor) rewrite the language they report.
Pin it from the console:

```js
localStorage.sumthing_currency = 'aud'
```

### Currency conversion

Convert between 40 supported currencies using live exchange rates. Rates are cached
for 24 hours, so conversions keep working offline.

```
50 USD in EUR
$100 to GBP
1000 JPY in AUD
€500 as CAD
US$100 into NZD
```

**Supported currencies:** USD, EUR, GBP, AUD, CAD, NZD, JPY, CHF, CNY, INR, SGD, HKD, KRW, SEK, NOK, DKK, BRL, ZAR, MXN, THB, IDR, MYR, PHP, VND, TWD, PLN, CZK, HUF, ILS, AED, SAR, ARS, CLP, EGP, NGN, KES, PKR, BDT, ISK, RON

### Rates

A price per unit is a currency value with a `per` unit.
A rate times a quantity of the same kind gives a currency amount.

```
$4.50/kg                    // $4.50/kg
$4.50 per kg
$4.50/kg * 300g             // $1.35
$25/hr * 8 hr               // $200.00
$4.50/kg * 2                // $9.00/kg
$1200 per month in per year // $14,400.00/year
$1200/month in year         // same
```

If the word after `/` is a variable, it divides by the variable: `$1000/days` with `days = 15`.

## Percentages

```
20% of $500          // $100
20% of 500           // 100
10% off $30          // $27
50% on $100          // $150
100 + 20%            // 120 (adds 20%)
100 - 20%            // 80 (subtracts 20%)
20% * 2              // 40%
```

### Percentage queries

```
50 is what % of 200         // 25%
50cm is what % of 1m        // 50%
50 is 25% of what           // 200
100 to 150 is what %        // 50%
30 is 25% off what          // 40
```

### Convert to percentage

```
0.75 as a percentage        // 75%
0.5 in a percent            // 50%
```

## Variables

Use `:` or `is` to assign a variable (adds to the running sum). Use `=` for constants (not included in the sum).

```
days = 15
food: $12 * days
transport: $3.50 * days
```

### Aggregation

Each of these consumes the `:` variables since the last aggregation or `---` line.
Values in different units or currencies combine the same way as `+`.

```
sum        // or total — sums all : variables since last sum
avg        // or average
minimum    // or lowest
maximum    // or highest
count      // how many values
prev + 5   // previous result
```

```
a: 5km
b: 500m
sum        // 5.5 km
```

With no `:` variables in the section, a sum uses the plain results of the lines above it.

```
$12
$30
sum        // $42.00
```

A heading line (starts with `#`) starts a new section, the same as `---`.

### Labels

A label with spaces works like a variable name, but you cannot use it in a formula.

```
Hotel in Bali: $400
Car hire: $60 x 3
sum        // $580.00
```

## Unit conversions

Convert between units with `in`, `to`, `into`, or `as`.

```
5km in m
10 feet to yards
100f to c
5km as miles
2l into ml
```

### Supported units

| Category    | Units                                                         |
| ----------- | ------------------------------------------------------------- |
| Length      | um, mm, cm, m/metres, km/kilometres, inch/inches ("), feet/ft ('), yard/yd, mile/mi |
| Mass        | mg, g/grams, kg/kilograms, oz/ounces, lb/lbs/pounds, stone, t/tonnes |
| Area        | sqm/m2/square metres, sqft/ft2/square feet, acre/acres, ha/hectares, sqkm/km2, sqmi |
| Volume      | ml, tsp, tbsp, floz, cup, pint/pt, quart/qt, l/litres, gallon/gal |
| Data        | b/bytes, kb, mb, gb, tb                                       |
| Time        | ms, sec/seconds, min/minutes, hr/hours, day/days, week/weeks   |
| Speed       | km/h (kph, kmh, kmph, kilometers per hour), mph (miles per hour), m/s (mps, meters per second), ft/s (fps, feet per second), kn/knot/knots |
| Temperature | celsius/c, fahrenheit/f, kelvin                                |
| Energy      | J/joules, kJ, cal, kcal, Wh, kWh                               |
| Power       | W/watts, kW, hp/horsepower                                     |
| Pressure    | kPa, bar, psi, atm                                             |
| Angle       | deg/degrees, rad/radians                                       |
| Data rate   | bps, kbps, Mbps, Gbps                                          |

Micrometres (`um`) and nautical miles (`nmi`) are also length units.
`W` and `J` need capitals.

Results stay in metric by default, but units like `lb`, `oz`, `ft`, `mi` and `sqft` are kept when
you use them: `5 lb + 3 lb` is `8 lb`, while `20kg plus 1900g` is `21.9 kg`.

Two lengths multiply to an area: `5m * 3m` is `15 m²`, and `10ft * 10ft` is `100 ft²`.

Volume and mass units can be cross-converted using water density (1 ml = 1 g):

```
2 cups in ml
1 gallon in l
1.5tbsp in grams
100g in ml
How many cups in 1500 ml
```

### Fractional units

No space between the fraction and the unit, or the `/` reads as division.

```
1/2inch + 1/4inch
3/4ft
```

### Cross-unit arithmetic

```
60 km/h * 2hr     // 120 km (speed x time = distance)
120km / 60 km/h   // 2 hours (distance / speed = time)
```

## Compound interest

```
$600 at 5% pa                              // 1 year, monthly compounding
$1000 for 5 years at 3% monthly
$600 for 10 years at 5% compounding quarterly
$1000 at 5% for 10 years                   // rate first also works
$1000 for 18 months at 6% monthly          // any time unit
```

Frequencies: `monthly`, `quarterly`, `annually`, `yearly`, `daily`, `weekly`
(monthly if you don't say). A duration with no unit means years.

## Timezone conversion

Convert times between 30+ timezones.

```
15:30 GMT in AEST
now in PST
3:30pm EST in UTC
8am GMT in JST
3pm Tokyo in London
now in New York
3pm in Tokyo           // from your local time
```

City names from the browser's timezone list work in place of a zone.
**Supported timezones:** UTC, GMT, BST, CET, CEST, EET, EEST, EST, EDT, CST, CDT, MST, MDT, PST, PDT, AKST, AKDT, HST, AEST, AEDT, ACST, AWST, NZST, NZDT, JST, KST, IST

## Dates and time

```
today                  // current date
now                    // current date and time
5 days from now
2 hours from now
5 days ago
weeks in 4 years       // 208.71
```

### Time spans

```
9am to 5:30pm          // 8.5 hr
10pm to 2am            // 4 hr (wraps past midnight)
mon: 9am to 5pm        // works as a variable, so a timesheet sums
```

### Date arithmetic

A date has no time of day, so the result shows the date only.
With no year, a date is in this year.

```
25 Dec                 // date literal
Dec 25 2027
1 Mar + 30 days        // a date
25 Dec - today         // days
days until 25 Dec      // days from today
weeks until 1 Mar
```

`today` and `now` work inside expressions.

## Comments

```
// This is a comment
5 + 3 // a note after the math
"normal price $65"     // quoted text is treated as a comment
---                    // separator line, starts a new section for sum
# Heading              // heading, also starts a new section
```

Keywords work in any casing, so `Sum` and `5 km In miles` also work.
A line of words only, such as `Groceries`, is a note.
A math line with a name that is not defined, a sum of different kinds of value such as `5km + 3kg`, or a conversion that cannot work such as `5km in grams`, shows an error message.
A plain number takes the unit it converts to: `5 in km` is 5 km.

## Editing

- Drag a number to change it: hold it still for a moment, then drag left or right.
  This works with a finger or a mouse.
  On a keyboard, Alt + Up or Alt + Down changes the number at the cursor (Shift for steps of 10).
  Results that change flash.
- Tap a result to copy it.
  Hold it, or right-click it, to show it in other units or currencies; tap one to add the conversion to the line.
- A `?` in the results column shows why a line has no result.
- With the cursor on a line, the results it uses (for `sum`, the lines it adds up) are marked.
- Tap with two fingers to undo.
- On a touch screen, a row of keys shows above the keyboard: math symbols, undo, redo, and suggestions for units and variable names.
- Select lines and press Ctrl/Cmd + Shift + E to move them to a new sheet.
  The variables they use come with them.
- Each sheet tab shows the sheet's last total.
- Deleting a sheet, or moving lines, shows an Undo button.
- Sheets stay in step between open tabs.
- Share links of long sheets are compressed.
- Sounds can be turned off in Help.

## Copy and paste

Copy puts each line and its result on one line, with a tab between them, so the text pastes into a spreadsheet as two columns.
When you paste that text back, the results are removed.

## Tests

Regression tests for the parser and evaluator.
They need Node only, and no install step.

```
node test/run.js
```

The tests pin the currency and the exchange rates, so a result does not change
with the machine that runs them.
Add a case to `test/cases.js` when you change the grammar.
