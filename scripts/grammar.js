import { UNIT_SPELLINGS, LOWERCASE_ONLY, TZ_LABELS } from './tables.js';
import { CURRENCY_CODES, CURRENCY_SYMBOLS } from './currency.js';

// Build an ordered alternation of terminals for a lexical rule
function alternation(items, indent = '    ') {
  return items.join(`\n${indent}| `);
}

// Single letters stay case-sensitive; everything else matches any casing
const unitSuffixes = UNIT_SPELLINGS.map(s =>
  LOWERCASE_ONLY.has(s) ? `"${s}" ~alnum` : `caseInsensitive<${JSON.stringify(s)}> ~alnum`
);

const currencyCodes = [...CURRENCY_CODES].map(c => `caseInsensitive<"${c}"> ~alnum`);
// Lettered prefixes match any casing (au$100)
const currencySymbols = CURRENCY_SYMBOLS.map(s =>
  /[a-z]/i.test(s) ? `caseInsensitive<${JSON.stringify(s)}>` : JSON.stringify(s)
);
const timezones = TZ_LABELS.map(z => `caseInsensitive<"${z}"> ~alnum`);

// A keyword in any casing, so "Sum" typed on a phone still works
const kw = (...words) => words.map(w => `caseInsensitive<"${w}"> ~alnum`).join(' | ');

export const grammarSource = String.raw`
Sumthing {
  Line
    = Comment
    | CompoundInterest
    | RelativeTime
    | TimezoneConversion
    | DateTime
    | Variable
    | PercentQuery
    | Calculation
    | WordsLine

  Calculation
    = Expression inKw aKw? pctWord                   -- inPercent
    | Expression inKw currencyCode                   -- inCurrency
    | Expression toKw currencyCode                   -- toCurrency
    | Expression inKw unitSuffix                     -- conversion
    | Expression toKw unitSuffix                     -- toConversion
    | Expression intoKw currencyCode                 -- intoCurrency
    | Expression intoKw unitSuffix                   -- intoConversion
    | Expression asKw aKw? pctWord                   -- asPercent
    | Expression asKw currencyCode                   -- asCurrency
    | Expression asKw unitSuffix                     -- asConversion
    | howKw manyKw unitSuffix inKw Expression          -- howManyConversion
    | unitSuffix inKw Expression                      -- reverseConversion
    | Expression

  PercentQuery
    = Expression isKw whatKw pctQWord ofKw Expression    -- whatPercentOf
    | Expression isKw Expression ofKw whatKw             -- isPercentOfWhat
    | Expression toKw Expression isKw whatKw pctQWord    -- percentChange
    | Expression isKw Expression offKw whatKw            -- isPercentOffWhat

  whatKw  = ${kw("what")}
  ofKw   = ${kw("of")}
  offKw  = ${kw("off")}
  onKw   = ${kw("on")}
  pctQWord = "%" | ${kw("percent")}

  RelativeTime
    = Expression fromKw nowKw   -- future
    | Expression agoKw          -- past

  agoKw = ${kw("ago")}

  // Left-recursive — ohm handles natively, gives left-associative trees
  Expression
    = Expression addOp Term                         -- add
    | Term

  addOp
    = "+" | "-"
    | ${kw("plus", "minus", "and", "with", "without")}

  Term
    = Term mulOp Power                              -- mul
    | Power

  mulOp
    = "*" | "/" | "×" | "÷"
    | "x" ~letter | ${kw("times")} | dividedByKw | ${kw("divided")}

  // One rule, so the alternation above keeps a single arity
  dividedByKw = caseInsensitive<"divided"> " "+ ${kw("by")}

  Power
    = Factor "^" Power                              -- pow
    | Factor

  Factor
    = "-" Factor                                    -- neg
    | "(" Expression ")"                            -- paren
    | PercentOff
    | PercentOf
    | PercentOn
    | Percent
    | Quantity
    | CurrencyWithCode
    | Currency
    | NumberLit
    | Sum
    | Prev
    | Average
    | Minimum
    | Maximum
    | Count
    | VariableRef

  Percent
    = number "%"

  // --- Aggregation keywords ---
  Sum
    = sumKw
  sumKw = ${kw("sum", "total")}

  Prev
    = prevKw
  prevKw = ${kw("prev", "previous")}

  Average
    = avgKw
  avgKw = ${kw("avg", "average")}

  // "min" is minutes, so aggregation uses the long forms only
  Minimum
    = minKw
  minKw = ${kw("minimum", "lowest")}

  Maximum
    = maxKw
  maxKw = ${kw("maximum", "highest")}

  Count
    = countKw
  countKw = ${kw("count")}

  // --- Variables ---
  // Calculation, so "price: $100 in EUR" assigns the converted value
  Variable
    = varName assignOp Calculation

  assignOp
    = "=" | ":" | isKw

  isKw
    = caseInsensitive<"is"> &(" ")

  varName
    = ~reserved nameStart nameRest*

  nameStart = letter | "_"
  nameRest  = alnum | "_"

  VariableRef
    = varName

  // --- Currency ---
  // Optional symbol: in "$100 AUD" the code wins
  CurrencyWithCode
    = currencySymbol? number kSuffix? currencyCode

  Currency
    = currencySymbol number kSuffix?

  currencySymbol
    = ${alternation(currencySymbols)}

  currencyCode
    = ${alternation(currencyCodes)}

  kSuffix
    = "K" | "k"

  // --- Percentages ---
  PercentOff
    = number "%" offKw Expression

  PercentOf
    = number "%" ofKw Expression

  PercentOn
    = number "%" onKw Expression

  // --- Compound Interest ---
  // Duration is an Expression, so "5 years" is a time quantity
  // Longest first: PEG won't retry a choice after a later term fails
  CompoundInterest
    = Expression forKw Expression atKw number "%" compoundingKw? frequencyWord?            -- full
    | Expression atKw number "%" paKw? compoundingKw? frequencyWord? forKw Expression      -- rateFirst
    | Expression atKw number "%" paKw                                                      -- simple

  atKw = ${kw("at")}
  paKw = ${kw("pa")}
  forKw = ${kw("for")}
  compoundingKw = ${kw("compounding")}
  frequencyWord
    = ${kw("monthly", "quarterly", "annually", "daily", "weekly", "yearly")}

  // --- From now / conversion / percentage ---
  fromKw  = ${kw("from")}
  nowKw   = ${kw("now")}
  inKw    = ${kw("in")}
  intoKw  = ${kw("into")}
  toKw    = ${kw("to")}
  asKw    = ${kw("as")}
  aKw     = ${kw("a")}
  howKw   = ${kw("how")}
  manyKw  = ${kw("many")}
  pctWord = ${kw("percentage", "percent")} | "%"

  // --- Units ---
  Quantity
    = fracQuantity                                     -- frac
    | number unitSuffix                                -- simple

  // Lexical rule: no implicit whitespace, so 1/8inch binds as one token
  fracQuantity = number "/" number unitSuffix

  NumberLit
    = number kSuffix?

  // --- Timezone Conversion ---
  TimezoneConversion
    = timeLiteral timezone inKw timezone    -- convert
    | dateKw inKw timezone                  -- nowInTz

  timeLiteral
    = number ":" number ampm                -- colonAmPm
    | number ":" number                     -- colon24
    | number ampm                           -- bareAmPm

  ampm = ${kw("am", "pm")}

  timezone
    = ${alternation(timezones)}

  // --- Date/Time ---
  DateTime
    = dateKw
  dateKw = ${kw("now", "today")}

  // --- Comments ---
  Comment
    = lineComment | inlineComment

  lineComment
    = "//" (~"\n" any)*

  inlineComment
    = "\"" (~"\"" ~"\n" any)* "\""?

  // --- Fallback (unrecognized text) ---
  WordsLine
    = wordChar+

  wordChar
    = letter | "_" | "." | "," | "?" | "!" | "'" | "&" | "#"

  // --- Reserved words ---
  // "x" stays lowercase like the operator, so "X" is a valid name
  reserved
    = ${kw("sum", "total", "now", "today", "prev", "previous", "avg", "average",
        "minimum", "maximum", "lowest", "highest", "count", "is", "to", "what")}
    | "x" ~alnum
    | currencyCode

  // --- Number primitives ---
  number
    = digit digit? digit? ("," digit digit digit)+ "." digit+   -- commaDecimal
    | digit+ "." digit+                                          -- decimal
    | digit digit? digit? ("," digit digit digit)+               -- commaWhole
    | digit+                                                      -- whole

  // --- Unit suffixes (generated from tables.js, longest spelling first) ---
  unitSuffix
    = ${alternation(unitSuffixes)}
    | "\"" | "'"
}
`;
