import { Decimal } from "@formatjs/bigdecimal";
import { LookupSupportedLocales, ResolveLocale, match } from "@formatjs/intl-localematcher";
// node_modules/.aspect_rules_js/@formatjs+fast-memoize@0.0.0/node_modules/@formatjs/fast-memoize/index.js
function memoize(fn, options) {
	const cache = options && options.cache ? options.cache : cacheDefault;
	const serializer = options && options.serializer ? options.serializer : serializerDefault;
	return (options && options.strategy ? options.strategy : strategyDefault)(fn, {
		cache,
		serializer
	});
}
function isPrimitive(value) {
	return value == null || typeof value === "number" || typeof value === "boolean";
}
function monadic(fn, cache, serializer, arg) {
	const cacheKey = isPrimitive(arg) ? arg : serializer(arg);
	let computedValue = cache.get(cacheKey);
	if (typeof computedValue === "undefined") {
		computedValue = fn.call(this, arg);
		cache.set(cacheKey, computedValue);
	}
	return computedValue;
}
function variadic(fn, cache, serializer) {
	const args = Array.prototype.slice.call(arguments, 3);
	const cacheKey = serializer(args);
	let computedValue = cache.get(cacheKey);
	if (typeof computedValue === "undefined") {
		computedValue = fn.apply(this, args);
		cache.set(cacheKey, computedValue);
	}
	return computedValue;
}
function assemble(fn, context, strategy, cache, serialize) {
	return strategy.bind(context, fn, cache, serialize);
}
function strategyDefault(fn, options) {
	const strategy = fn.length === 1 ? monadic : variadic;
	return assemble(fn, this, strategy, options.cache.create(), options.serializer);
}
function strategyVariadic(fn, options) {
	return assemble(fn, this, variadic, options.cache.create(), options.serializer);
}
function strategyMonadic(fn, options) {
	return assemble(fn, this, monadic, options.cache.create(), options.serializer);
}
const serializerDefault = function() {
	return JSON.stringify(arguments);
};
var ObjectWithoutPrototypeCache = class {
	constructor() {
		this.cache = Object.create(null);
	}
	get(key) {
		return this.cache[key];
	}
	set(key, value) {
		this.cache[key] = value;
	}
};
const cacheDefault = { create: function create() {
	return new ObjectWithoutPrototypeCache();
} };
const strategies = {
	variadic: strategyVariadic,
	monadic: strategyMonadic
};
// packages/ecma402-abstract/utils.js
function repeat(s, times) {
	if (typeof s.repeat === "function") return s.repeat(times);
	const arr = Array.from({ length: times });
	for (let i = 0; i < arr.length; i++) arr[i] = s;
	return arr.join("");
}
function defineProperty(target, name, { value }) {
	Object.defineProperty(target, name, {
		configurable: true,
		enumerable: false,
		writable: true,
		value
	});
}
function ensureIntl() {
	if (typeof Intl === "undefined") Object.defineProperty(globalThis, "Intl", {
		configurable: true,
		enumerable: false,
		writable: true,
		value: {}
	});
	return Intl;
}
function invariant$1(condition, message, Err = Error) {
	if (!condition) throw new Err(message);
}
memoize((...args) => new Intl.NumberFormat(...args), { strategy: strategies.variadic });
const createMemoizedPluralRules = memoize((...args) => new Intl.PluralRules(...args), { strategy: strategies.variadic });
memoize((...args) => new Intl.ListFormat(...args), { strategy: strategies.variadic });
// packages/ecma402-abstract/NumberFormat/compact-patterns.js
const indexes = /* @__PURE__ */ new WeakMap();
function prepareCompactPatterns(patterns) {
	const entries = /* @__PURE__ */ new Map();
	let maximum = -1;
	for (const key of Object.keys(patterns)) {
		invariant$1(/^10*$/.test(key), "Invalid compact magnitude");
		const magnitude = key.length - 1;
		const rules = patterns[key];
		const zeros = rules.other.match(/0+/);
		invariant$1(zeros !== null, "Missing compact number slot");
		entries.set(magnitude, {
			rules,
			exponent: rules.other === "0" ? 0 : magnitude + 1 - zeros[0].length
		});
		maximum = Math.max(maximum, magnitude);
	}
	indexes.set(patterns, {
		maximum,
		entries
	});
}
function invalidateCompactPatterns(patterns) {
	indexes.delete(patterns);
}
function getCompactPattern(patterns, magnitude) {
	if (!patterns || magnitude < 0) return void 0;
	if (!indexes.has(patterns)) prepareCompactPatterns(patterns);
	const index = indexes.get(patterns);
	return index.entries.get(Math.min(magnitude, index.maximum));
}
// node_modules/.aspect_rules_js/@formatjs_generated+cldr.supported-locales@0.0.0/node_modules/@formatjs_generated/cldr.supported-locales/default-content.js
const defaultContent = {
	"ady": ["ady-RU"],
	"af": ["af-ZA"],
	"agq": ["agq-CM"],
	"ak": ["ak-GH"],
	"am": ["am-ET"],
	"ar": ["ar-001"],
	"as": ["as-IN"],
	"asa": ["asa-TZ"],
	"ast": ["ast-ES"],
	"az-Cyrl": ["az-Cyrl-AZ"],
	"az-Latn": ["az-Latn-AZ"],
	"ba": ["ba-RU"],
	"bal-Latn": ["bal-Latn-PK"],
	"bas": ["bas-CM"],
	"be": ["be-BY"],
	"bem": ["bem-ZM"],
	"bez": ["bez-TZ"],
	"bg": ["bg-BG"],
	"bgc": ["bgc-IN"],
	"bho": ["bho-IN"],
	"blo": ["blo-BJ"],
	"bm": ["bm-ML"],
	"bn": ["bn-BD"],
	"bo": ["bo-CN"],
	"br": ["br-FR"],
	"brx": ["brx-IN"],
	"bs-Cyrl": ["bs-Cyrl-BA"],
	"bs-Latn": ["bs-Latn-BA"],
	"bua": ["bua-RU"],
	"ca": ["ca-ES"],
	"ccp": ["ccp-BD"],
	"ce": ["ce-RU"],
	"ceb": ["ceb-PH"],
	"cgg": ["cgg-UG"],
	"chr": ["chr-US"],
	"ckb": ["ckb-IQ"],
	"cop": ["cop-EG"],
	"cs": ["cs-CZ"],
	"csw": ["csw-CA"],
	"cv": ["cv-RU"],
	"cy": ["cy-GB"],
	"da": ["da-DK"],
	"dav": ["dav-KE"],
	"de": ["de-DE"],
	"dje": ["dje-NE"],
	"doi": ["doi-IN"],
	"dsb": ["dsb-DE"],
	"dua": ["dua-CM"],
	"dyo": ["dyo-SN"],
	"dz": ["dz-BT"],
	"ebu": ["ebu-KE"],
	"ee": ["ee-GH"],
	"el": ["el-GR"],
	"en": ["en-US"],
	"eo": ["eo-001"],
	"es": ["es-ES"],
	"et": ["et-EE"],
	"eu": ["eu-ES"],
	"ewo": ["ewo-CM"],
	"fa": ["fa-IR"],
	"ff-Adlm": ["ff-Adlm-GN"],
	"ff-Latn": ["ff-Latn-SN"],
	"fi": ["fi-FI"],
	"fil": ["fil-PH"],
	"fo": ["fo-FO"],
	"fr": ["fr-FR"],
	"fur": ["fur-IT"],
	"fy": ["fy-NL"],
	"ga": ["ga-IE"],
	"gaa": ["gaa-GH"],
	"gd": ["gd-GB"],
	"gl": ["gl-ES"],
	"gsw": ["gsw-CH"],
	"gu": ["gu-IN"],
	"guz": ["guz-KE"],
	"gv": ["gv-IM"],
	"ha": ["ha-NG"],
	"haw": ["haw-US"],
	"he": ["he-IL"],
	"hi": ["hi-IN"],
	"hi-Latn": ["hi-Latn-IN"],
	"hr": ["hr-HR"],
	"hsb": ["hsb-DE"],
	"hu": ["hu-HU"],
	"hy": ["hy-AM"],
	"ia": ["ia-001"],
	"id": ["id-ID"],
	"ie": ["ie-EE"],
	"ig": ["ig-NG"],
	"ii": ["ii-CN"],
	"is": ["is-IS"],
	"it": ["it-IT"],
	"ja": ["ja-JP"],
	"jgo": ["jgo-CM"],
	"jmc": ["jmc-TZ"],
	"jv": ["jv-ID"],
	"ka": ["ka-GE"],
	"kab": ["kab-DZ"],
	"kam": ["kam-KE"],
	"kbd": ["kbd-RU"],
	"kde": ["kde-TZ"],
	"kea": ["kea-CV"],
	"kek": ["kek-GT"],
	"kgp": ["kgp-BR"],
	"khq": ["khq-ML"],
	"ki": ["ki-KE"],
	"kk-Arab": ["kk-Arab-CN"],
	"kk-Cyrl": ["kk-Cyrl-KZ"],
	"kkj": ["kkj-CM"],
	"kl": ["kl-GL"],
	"kln": ["kln-KE"],
	"km": ["km-KH"],
	"kn": ["kn-IN"],
	"ko": ["ko-KR"],
	"kok-Deva": ["kok-Deva-IN"],
	"kok-Latn": ["kok-Latn-IN"],
	"ks-Arab": ["ks-Arab-IN"],
	"ks-Deva": ["ks-Deva-IN"],
	"ksb": ["ksb-TZ"],
	"ksf": ["ksf-CM"],
	"ksh": ["ksh-DE"],
	"ku-Latn": ["ku-Latn-TR"],
	"kw": ["kw-GB"],
	"kxv-Deva": ["kxv-Deva-IN"],
	"kxv-Latn": ["kxv-Latn-IN"],
	"kxv-Orya": ["kxv-Orya-IN"],
	"kxv-Telu": ["kxv-Telu-IN"],
	"ky": ["ky-KG"],
	"lag": ["lag-TZ"],
	"lb": ["lb-LU"],
	"lg": ["lg-UG"],
	"lij": ["lij-IT"],
	"lkt": ["lkt-US"],
	"lld": ["lld-IT"],
	"lmo": ["lmo-IT"],
	"ln": ["ln-CD"],
	"lo": ["lo-LA"],
	"lrc": ["lrc-IR"],
	"lt": ["lt-LT"],
	"lu": ["lu-CD"],
	"luo": ["luo-KE"],
	"luy": ["luy-KE"],
	"lv": ["lv-LV"],
	"mai": ["mai-IN"],
	"mas": ["mas-KE"],
	"mer": ["mer-KE"],
	"mfe": ["mfe-MU"],
	"mg": ["mg-MG"],
	"mgh": ["mgh-MZ"],
	"mgo": ["mgo-CM"],
	"mi": ["mi-NZ"],
	"mk": ["mk-MK"],
	"ml": ["ml-IN"],
	"mn": ["mn-MN"],
	"mni-Beng": ["mni-Beng-IN"],
	"mr": ["mr-IN"],
	"ms": ["ms-MY"],
	"mt": ["mt-MT"],
	"mua": ["mua-CM"],
	"my": ["my-MM"],
	"mzn": ["mzn-IR"],
	"naq": ["naq-NA"],
	"nb": ["nb-NO"],
	"nd": ["nd-ZW"],
	"nds": ["nds-DE"],
	"ne": ["ne-NP"],
	"nl": ["nl-NL"],
	"nmg": ["nmg-CM"],
	"nn": ["nn-NO"],
	"nnh": ["nnh-CM"],
	"nqo": ["nqo-GN"],
	"nso": ["nso-ZA"],
	"nus": ["nus-SS"],
	"nyn": ["nyn-UG"],
	"oc": ["oc-FR"],
	"om": ["om-ET"],
	"or": ["or-IN"],
	"os": ["os-GE"],
	"pa-Arab": ["pa-Arab-PK"],
	"pa-Guru": ["pa-Guru-IN"],
	"pcm": ["pcm-NG"],
	"pl": ["pl-PL"],
	"pms": ["pms-IT"],
	"prg": ["prg-PL"],
	"ps": ["ps-AF"],
	"pt": ["pt-BR"],
	"qu": ["qu-PE"],
	"quc": ["quc-GT"],
	"raj": ["raj-IN"],
	"rm": ["rm-CH"],
	"rn": ["rn-BI"],
	"ro": ["ro-RO"],
	"rof": ["rof-TZ"],
	"ru": ["ru-RU"],
	"rw": ["rw-RW"],
	"rwk": ["rwk-TZ"],
	"sa": ["sa-IN"],
	"sah": ["sah-RU"],
	"saq": ["saq-KE"],
	"sat-Olck": ["sat-Olck-IN"],
	"sbp": ["sbp-TZ"],
	"sc": ["sc-IT"],
	"scn": ["scn-IT"],
	"sd-Arab": ["sd-Arab-PK"],
	"sd-Deva": ["sd-Deva-IN"],
	"se": ["se-NO"],
	"seh": ["seh-MZ"],
	"ses": ["ses-ML"],
	"sg": ["sg-CF"],
	"shi-Latn": ["shi-Latn-MA"],
	"shi-Tfng": ["shi-Tfng-MA"],
	"shn": ["shn-MM"],
	"si": ["si-LK"],
	"sk": ["sk-SK"],
	"sl": ["sl-SI"],
	"smn": ["smn-FI"],
	"sn": ["sn-ZW"],
	"so": ["so-SO"],
	"sq": ["sq-AL"],
	"sr-Cyrl": ["sr-Cyrl-RS"],
	"sr-Latn": ["sr-Latn-RS"],
	"st": ["st-ZA"],
	"su-Latn": ["su-Latn-ID"],
	"suz-Sunu": ["suz-Sunu-NP"],
	"sv": ["sv-SE"],
	"sw": ["sw-TZ"],
	"syr": ["syr-IQ"],
	"szl": ["szl-PL"],
	"ta": ["ta-IN"],
	"te": ["te-IN"],
	"teo": ["teo-UG"],
	"tg": ["tg-TJ"],
	"th": ["th-TH"],
	"ti": ["ti-ET"],
	"tk": ["tk-TM"],
	"tn": ["tn-ZA"],
	"to": ["to-TO"],
	"tok": ["tok-001"],
	"tr": ["tr-TR"],
	"tt": ["tt-RU"],
	"twq": ["twq-NE"],
	"tyv": ["tyv-RU"],
	"tzm": ["tzm-MA"],
	"ug": ["ug-CN"],
	"uk": ["uk-UA"],
	"ur": ["ur-PK"],
	"uz-Arab": ["uz-Arab-AF"],
	"uz-Cyrl": ["uz-Cyrl-UZ"],
	"uz-Latn": ["uz-Latn-UZ"],
	"vai-Latn": ["vai-Latn-LR"],
	"vai-Vaii": ["vai-Vaii-LR"],
	"vec": ["vec-IT"],
	"vi": ["vi-VN"],
	"vmw": ["vmw-MZ"],
	"vun": ["vun-TZ"],
	"wae": ["wae-CH"],
	"wo": ["wo-SN"],
	"xh": ["xh-ZA"],
	"xnr": ["xnr-IN"],
	"xog": ["xog-UG"],
	"yav": ["yav-CM"],
	"yi": ["yi-UA"],
	"yo": ["yo-NG"],
	"yrl": ["yrl-BR"],
	"yue-Hans": ["yue-Hans-CN"],
	"yue-Hant": ["yue-Hant-HK"],
	"za": ["za-CN"],
	"zgh": ["zgh-MA"],
	"zh-Hans": ["zh-Hans-CN"],
	"zh-Hant": ["zh-Hant-TW"],
	"zu": ["zu-ZA"]
};
// packages/ecma402-abstract/registerLocaleData.js
const explicitLocales = /* @__PURE__ */ new WeakMap();
function registerLocaleData(locale, data, localeData, availableLocales) {
	let loaded = explicitLocales.get(localeData);
	if (!loaded) {
		loaded = /* @__PURE__ */ new Set();
		explicitLocales.set(localeData, loaded);
	}
	loaded.add(locale);
	const locales = [locale, ...defaultContent[locale] || []];
	for (const tag of locales) {
		if (tag === locale || !loaded.has(tag) || localeData[tag] === void 0) localeData[tag] = data;
		availableLocales.add(tag);
	}
	for (const tag of locales) {
		const parts = tag.split("-");
		const fallbacks = [];
		while (parts.length > 1) {
			if (parts.length > 2 && parts[1].length === 4) fallbacks.push([parts[0], ...parts.slice(2)].join("-"));
			parts.pop();
			fallbacks.push(parts.join("-"));
		}
		for (const fallback of fallbacks) {
			if (localeData[fallback] === void 0) localeData[fallback] = localeData[tag];
			availableLocales.add(fallback);
		}
	}
}
// packages/ecma262-abstract/OrdinaryHasInstance.js
function IsCallable$1(fn) {
	return typeof fn === "function";
}
/**
* https://tc39.es/ecma262/#sec-ordinaryhasinstance
*/
function OrdinaryHasInstance(C, O, internalSlots) {
	if (!IsCallable$1(C)) return false;
	if (internalSlots?.boundTargetFunction) return O instanceof internalSlots?.boundTargetFunction;
	if (typeof O !== "object") return false;
	let P = C.prototype;
	if (typeof P !== "object") throw new TypeError("OrdinaryHasInstance called on an object with an invalid prototype property.");
	return Object.prototype.isPrototypeOf.call(P, O);
}
// packages/ecma402-abstract/CanonicalizeLocaleList.js
/**
* http://ecma-international.org/ecma-402/7.0/index.html#sec-canonicalizelocalelist
* @param locales
*/
function CanonicalizeLocaleList(locales) {
	return Intl.getCanonicalLocales(locales);
}
// packages/ecma402-abstract/NumberFormat/ComputeExponentForMagnitude.js
/**
* The abstract operation ComputeExponentForMagnitude computes an exponent by which to scale a
* number of the given magnitude (power of ten of the most significant digit) according to the
* locale and the desired notation (scientific, engineering, or compact).
*/
function ComputeExponentForMagnitude(internalSlots, magnitude) {
	const { notation, dataLocaleData, numberingSystem } = internalSlots;
	switch (notation) {
		case "standard": return 0;
		case "scientific": return magnitude.toNumber();
		case "engineering": return magnitude.div(3).floor().times(3).toNumber();
		default: {
			invariant$1(notation === "compact", "Invalid notation");
			const { compactDisplay, style, currencyDisplay } = internalSlots;
			let thresholdMap;
			if (style === "currency" && currencyDisplay !== "name") thresholdMap = (dataLocaleData.numbers.currency[numberingSystem] || dataLocaleData.numbers.currency[dataLocaleData.numbers.nu[0]]).short;
			else {
				const decimal = dataLocaleData.numbers.decimal[numberingSystem] || dataLocaleData.numbers.decimal[dataLocaleData.numbers.nu[0]];
				thresholdMap = compactDisplay === "long" ? decimal.long : decimal.short;
			}
			return getCompactPattern(thresholdMap, magnitude.toNumber())?.exponent ?? 0;
		}
	}
}
// packages/ecma402-abstract/constants.js
const ZERO = new Decimal(0);
const NEGATIVE_ZERO = new Decimal(-0);
// packages/ecma402-abstract/NumberFormat/GetUnsignedRoundingMode.js
const negativeMapping = {
	ceil: "zero",
	floor: "infinity",
	expand: "infinity",
	trunc: "zero",
	halfCeil: "half-zero",
	halfFloor: "half-infinity",
	halfExpand: "half-infinity",
	halfTrunc: "half-zero",
	halfEven: "half-even"
};
const positiveMapping = {
	ceil: "infinity",
	floor: "zero",
	expand: "infinity",
	trunc: "zero",
	halfCeil: "half-infinity",
	halfFloor: "half-zero",
	halfExpand: "half-infinity",
	halfTrunc: "half-zero",
	halfEven: "half-even"
};
function GetUnsignedRoundingMode(roundingMode, isNegative) {
	if (isNegative) return negativeMapping[roundingMode];
	return positiveMapping[roundingMode];
}
// packages/ecma402-abstract/NumberFormat/ApplyUnsignedRoundingMode.js
function ApplyUnsignedRoundingMode(x, r1, r2, unsignedRoundingMode) {
	if (x.eq(r1) || r1.eq(r2)) return r1;
	if (x.eq(r2)) return r2;
	invariant$1(r1.lessThan(x) && x.lessThan(r2), `x should be between r1 and r2 but x=${x}, r1=${r1}, r2=${r2}`);
	if (unsignedRoundingMode === "zero") return r1;
	if (unsignedRoundingMode === "infinity") return r2;
	const d1 = x.minus(r1);
	const d2 = r2.minus(x);
	if (d1.lessThan(d2)) return r1;
	if (d2.lessThan(d1)) return r2;
	invariant$1(d1.eq(d2), "d1 should be equal to d2");
	if (unsignedRoundingMode === "half-zero") return r1;
	if (unsignedRoundingMode === "half-infinity") return r2;
	invariant$1(unsignedRoundingMode === "half-even", "unsignedRoundingMode should be half-even");
	if (r1.div(r2.minus(r1)).mod(2).isZero()) return r1;
	return r2;
}
// packages/ecma402-abstract/NumberFormat/decimal-cache.js
const powersOfTen = /* @__PURE__ */ new Map();
function getPowerOf10(exponent) {
	const n = typeof exponent === "number" ? exponent : exponent.toNumber();
	const cached = powersOfTen.get(n);
	if (cached !== void 0) return cached;
	const power = Decimal.pow(10, n);
	if (Number.isInteger(n) && n >= -324 && n <= 324) powersOfTen.set(n, power);
	return power;
}
// packages/ecma402-abstract/NumberFormat/ToRawFixed.js
function ToRawFixedFn(n, f) {
	return n.times(getPowerOf10(-f));
}
function findN1R1(x, f, roundingIncrement) {
	const n1 = x.times(getPowerOf10(f)).floor().div(roundingIncrement).floor().times(roundingIncrement);
	return {
		n1,
		r1: ToRawFixedFn(n1, f)
	};
}
function findN2R2(x, f, roundingIncrement) {
	const n2 = x.times(getPowerOf10(f)).ceil().div(roundingIncrement).ceil().times(roundingIncrement);
	return {
		n2,
		r2: ToRawFixedFn(n2, f)
	};
}
/**
* https://tc39.es/ecma402/#sec-torawfixed
* @param x a finite non-negative Number or BigInt
* @param minFraction an integer between 0 and 100
* @param maxFraction an integer between 0 and 100
*/
function ToRawFixed(x, minFraction, maxFraction, roundingIncrement, unsignedRoundingMode) {
	if (roundingIncrement === 1 && x.isInteger()) {
		const integer = x.toString();
		return {
			formattedString: integer + (minFraction === 0 ? "" : "." + repeat("0", minFraction)),
			roundedNumber: x,
			integerDigitsCount: integer.length,
			roundingMagnitude: -maxFraction
		};
	}
	const f = maxFraction;
	const { n1, r1 } = findN1R1(x, f, roundingIncrement);
	const { n2, r2 } = findN2R2(x, f, roundingIncrement);
	const r = ApplyUnsignedRoundingMode(x, r1, r2, unsignedRoundingMode);
	let n, xFinal;
	let m;
	if (r.eq(r1)) {
		n = n1;
		xFinal = r1;
	} else {
		n = n2;
		xFinal = r2;
	}
	if (n.isZero()) m = "0";
	else m = n.toString();
	let int;
	if (f !== 0) {
		let k = m.length;
		if (k <= f) {
			m = repeat("0", f - k + 1) + m;
			k = f + 1;
		}
		const a = m.slice(0, k - f);
		const b = m.slice(m.length - f);
		m = a + "." + b;
		int = a.length;
	} else int = m.length;
	let cut = maxFraction - minFraction;
	while (cut > 0 && m[m.length - 1] === "0") {
		m = m.slice(0, m.length - 1);
		cut--;
	}
	if (m[m.length - 1] === ".") m = m.slice(0, m.length - 1);
	return {
		formattedString: m,
		roundedNumber: xFinal,
		integerDigitsCount: int,
		roundingMagnitude: -f
	};
}
// packages/ecma402-abstract/NumberFormat/ToRawPrecision.js
function findN1E1R1(x, p) {
	const maxN1 = getPowerOf10(p);
	const minN1 = getPowerOf10(p - 1);
	let e1 = x.log(10).floor();
	const divisor = getPowerOf10(e1.minus(p).plus(1));
	let n1 = x.div(divisor).floor();
	let r1 = n1.times(divisor);
	if (n1.greaterThanOrEqualTo(maxN1)) {
		e1 = e1.plus(1);
		const newDivisor = getPowerOf10(e1.minus(p).plus(1));
		n1 = x.div(newDivisor).floor();
		r1 = n1.times(newDivisor);
	} else if (n1.lessThan(minN1)) {
		e1 = e1.minus(1);
		const newDivisor = getPowerOf10(e1.minus(p).plus(1));
		n1 = x.div(newDivisor).floor();
		r1 = n1.times(newDivisor);
	}
	if (r1.lessThanOrEqualTo(x) && n1.lessThan(maxN1) && n1.greaterThanOrEqualTo(minN1)) return {
		n1,
		e1,
		r1
	};
	let currentE1 = x.div(minN1).log(10).plus(p).minus(1).ceil();
	while (true) {
		const currentDivisor = getPowerOf10(currentE1.minus(p).plus(1));
		let currentN1 = x.div(currentDivisor).floor();
		if (currentN1.lessThan(maxN1) && currentN1.greaterThanOrEqualTo(minN1)) {
			const currentR1 = currentN1.times(currentDivisor);
			if (currentR1.lessThanOrEqualTo(x)) return {
				n1: currentN1,
				e1: currentE1,
				r1: currentR1
			};
		}
		currentE1 = currentE1.minus(1);
	}
}
function findN2E2R2(x, p) {
	const maxN2 = getPowerOf10(p);
	const minN2 = getPowerOf10(p - 1);
	let e2 = x.log(10).floor();
	const divisor = getPowerOf10(e2.minus(p).plus(1));
	let n2 = x.div(divisor).ceil();
	let r2 = n2.times(divisor);
	if (n2.greaterThanOrEqualTo(maxN2)) {
		e2 = e2.plus(1);
		const newDivisor = getPowerOf10(e2.minus(p).plus(1));
		n2 = x.div(newDivisor).ceil();
		r2 = n2.times(newDivisor);
	} else if (n2.lessThan(minN2)) {
		e2 = e2.minus(1);
		const newDivisor = getPowerOf10(e2.minus(p).plus(1));
		n2 = x.div(newDivisor).ceil();
		r2 = n2.times(newDivisor);
	}
	if (r2.greaterThanOrEqualTo(x) && n2.lessThan(maxN2) && n2.greaterThanOrEqualTo(minN2)) return {
		n2,
		e2,
		r2
	};
	let currentE2 = x.div(maxN2).log(10).plus(p).minus(1).floor();
	while (true) {
		const currentDivisor = getPowerOf10(currentE2.minus(p).plus(1));
		let currentN2 = x.div(currentDivisor).ceil();
		if (currentN2.lessThan(maxN2) && currentN2.greaterThanOrEqualTo(minN2)) {
			const currentR2 = currentN2.times(currentDivisor);
			if (currentR2.greaterThanOrEqualTo(x)) return {
				n2: currentN2,
				e2: currentE2,
				r2: currentR2
			};
		}
		currentE2 = currentE2.plus(1);
	}
}
/**
* https://tc39.es/ecma402/#sec-torawprecision
* @param x a finite non-negative Number or BigInt
* @param minPrecision an integer between 1 and 21
* @param maxPrecision an integer between 1 and 21
*/
function ToRawPrecision(x, minPrecision, maxPrecision, unsignedRoundingMode) {
	const p = maxPrecision;
	let m;
	let e;
	let xFinal;
	if (x.isZero()) {
		m = repeat("0", p);
		e = 0;
		xFinal = ZERO;
	} else {
		const { n1, e1, r1 } = findN1E1R1(x, p);
		const { n2, e2, r2 } = findN2E2R2(x, p);
		let r = ApplyUnsignedRoundingMode(x, r1, r2, unsignedRoundingMode);
		let n;
		if (r.eq(r1)) {
			n = n1;
			e = e1.toNumber();
			xFinal = r1;
		} else {
			n = n2;
			e = e2.toNumber();
			xFinal = r2;
		}
		m = n.toString();
	}
	let int;
	if (e >= p - 1) {
		m = m + repeat("0", e - p + 1);
		int = e + 1;
	} else if (e >= 0) {
		m = m.slice(0, e + 1) + "." + m.slice(m.length - (p - (e + 1)));
		int = e + 1;
	} else {
		invariant$1(e < 0, "e should be less than 0");
		m = "0." + repeat("0", -e - 1) + m;
		int = 1;
	}
	if (m.includes(".") && maxPrecision > minPrecision) {
		let cut = maxPrecision - minPrecision;
		while (cut > 0 && m[m.length - 1] === "0") {
			m = m.slice(0, m.length - 1);
			cut--;
		}
		if (m[m.length - 1] === ".") m = m.slice(0, m.length - 1);
	}
	return {
		formattedString: m,
		roundedNumber: xFinal,
		integerDigitsCount: int,
		roundingMagnitude: e - p + 1
	};
}
// packages/ecma402-abstract/NumberFormat/FormatNumericToString.js
/**
* https://tc39.es/ecma402/#sec-formatnumberstring
*/
function FormatNumericToString(intlObject, _x) {
	let x = _x;
	let sign;
	if (x.isZero() && x.isNegative()) {
		sign = "negative";
		x = ZERO;
	} else {
		invariant$1(x.isFinite(), "NumberFormatDigitInternalSlots value is not finite");
		if (x.lessThan(0)) sign = "negative";
		else sign = "positive";
		if (sign === "negative") x = x.negated();
	}
	let result;
	const roundingType = intlObject.roundingType;
	const unsignedRoundingMode = GetUnsignedRoundingMode(intlObject.roundingMode, sign === "negative");
	switch (roundingType) {
		case "significantDigits":
			result = ToRawPrecision(x, intlObject.minimumSignificantDigits, intlObject.maximumSignificantDigits, unsignedRoundingMode);
			break;
		case "fractionDigits":
			result = ToRawFixed(x, intlObject.minimumFractionDigits, intlObject.maximumFractionDigits, intlObject.roundingIncrement, unsignedRoundingMode);
			break;
		default:
			let sResult = ToRawPrecision(x, intlObject.minimumSignificantDigits, intlObject.maximumSignificantDigits, unsignedRoundingMode);
			let fResult = ToRawFixed(x, intlObject.minimumFractionDigits, intlObject.maximumFractionDigits, intlObject.roundingIncrement, unsignedRoundingMode);
			if (intlObject.roundingType === "morePrecision") {
				if (sResult.roundingMagnitude <= fResult.roundingMagnitude) result = sResult;
				else result = fResult;
			} else {
				invariant$1(intlObject.roundingType === "lessPrecision", "Invalid roundingType");
				if (sResult.roundingMagnitude <= fResult.roundingMagnitude) result = fResult;
				else result = sResult;
			}
	}
	x = result.roundedNumber;
	let string = result.formattedString;
	if (intlObject.trailingZeroDisplay === "stripIfInteger" && x.isInteger()) {
		let i = string.indexOf(".");
		if (i > -1) string = string.slice(0, i);
	}
	const int = result.integerDigitsCount;
	const minInteger = intlObject.minimumIntegerDigits;
	if (int < minInteger) string = repeat("0", minInteger - int) + string;
	if (sign === "negative") {
		if (x.isZero()) x = NEGATIVE_ZERO;
		else x = x.negated();
	}
	return {
		roundedNumber: x,
		formattedString: string
	};
}
// packages/ecma402-abstract/NumberFormat/ComputeExponent.js
/**
* The abstract operation ComputeExponent computes an exponent (power of ten) by which to scale x
* according to the number formatting settings. It handles cases such as 999 rounding up to 1000,
* requiring a different exponent.
*
* NOT IN SPEC: returns magnitude and reusable positive rounding when scaling is unchanged.
*/
function ComputeExponent(internalSlots, x) {
	if (x.isZero()) return [0, 0];
	const negative = x.isNegative();
	if (negative) x = x.negated();
	const xNum = x.toNumber();
	let magnitude;
	if (Number.isFinite(xNum) && Number.isSafeInteger(xNum) && xNum > 0 && xNum <= 999999) magnitude = new Decimal(Math.floor(Math.log10(xNum)));
	else magnitude = x.log(10).floor();
	const exponent = ComputeExponentForMagnitude(internalSlots, magnitude);
	x = x.times(getPowerOf10(-exponent));
	const formatNumberResult = FormatNumericToString(internalSlots, x);
	const preview = negative ? void 0 : formatNumberResult;
	if (formatNumberResult.roundedNumber.isZero()) return [
		exponent,
		magnitude.toNumber(),
		preview
	];
	const roundedNum = formatNumberResult.roundedNumber.toNumber();
	let newMagnitude;
	if (Number.isFinite(roundedNum) && Number.isSafeInteger(roundedNum) && roundedNum > 0 && roundedNum <= 999999) newMagnitude = new Decimal(Math.floor(Math.log10(roundedNum)));
	else newMagnitude = formatNumberResult.roundedNumber.log(10).floor();
	if (newMagnitude.eq(magnitude.minus(exponent))) return [
		exponent,
		magnitude.toNumber(),
		preview
	];
	const nextMagnitude = magnitude.plus(1);
	const nextExponent = ComputeExponentForMagnitude(internalSlots, nextMagnitude);
	return [
		nextExponent,
		nextMagnitude.toNumber(),
		nextExponent === exponent ? preview : void 0
	];
}
// packages/ecma402-abstract/NumberFormat/number-patterns.js
const NUMBER = /[#0](?:[.,][#0]+)*/g;
const TOKENS = /({c:[^}]+}|\{approximatelySign\}|\{0\}|[¤%\-+])/g;
const cache = /* @__PURE__ */ new WeakMap();
const prepared = /* @__PURE__ */ new WeakMap();
function approximate(pattern, sign) {
	const index = sign === 0 ? -1 : pattern.indexOf(sign === 1 ? "+" : "-");
	return index < 0 ? `{approximatelySign}${pattern}` : `${pattern.slice(0, index)}{approximatelySign}${pattern.slice(index)}`;
}
function compile(pattern, compact) {
	if (!pattern.includes(";")) pattern = `${pattern};-${pattern}`;
	const [positive, negative] = pattern.split(";");
	const signed = [
		positive,
		negative,
		negative.includes("-") ? negative.replace(/-/g, "+") : `+${positive}`
	];
	return [...signed, ...signed.map((value, index) => index === 0 && negative.includes("-") && !compact ? negative.replace("-", "{approximatelySign}") : approximate(value, index === 0 ? 0 : index === 1 ? -1 : 1))].map((value, index) => {
		if (compact) {
			const base = signed[index % 3].replace(/([^\s;\-+\d¤]+)/g, "{c:$1}").replace(/0+/, "0");
			value = index < 3 ? base : approximate(base, index % 3 === 0 ? 0 : index % 3 === 1 ? -1 : 1);
		}
		NUMBER.lastIndex = 0;
		const number = NUMBER.exec(value)?.[0];
		if (!number && !compact) throw new Error(`Missing number pattern: ${pattern}`);
		const groups = (number || "0").split(".")[0].split(",");
		const primary = groups.length > 1 ? groups[groups.length - 1].length : 3;
		const secondary = groups.length > 2 ? groups[groups.length - 2].length : primary;
		const parts = [];
		for (const token of value.replace(NUMBER, "{0}").replace(/'(.)'/g, "$1").split(TOKENS)) {
			if (!token) continue;
			switch (token) {
				case "{0}":
					parts.push(["number", ""]);
					break;
				case "{approximatelySign}":
					parts.push(["approximatelySign", ""]);
					break;
				case "-":
					parts.push(["minusSign", ""]);
					break;
				case "+":
					parts.push(["plusSign", ""]);
					break;
				case "%":
					parts.push(["percentSign", ""]);
					break;
				case "¤":
					parts.push(["currency", ""]);
					break;
				default: parts.push(token.startsWith("{c:") ? ["compact", token.slice(3, -1)] : ["literal", token]);
			}
		}
		return {
			grouping: [primary, secondary],
			parts
		};
	});
}
function getNumberPattern(data, pattern, compact, sign, approximately) {
	const index = (sign === 0 ? 0 : sign === -1 ? 1 : 2) + (approximately ? 3 : 0);
	const generated = data.patternPlans;
	if (generated?.version === 1) {
		const ids = (compact ? generated.compact : generated.standard)[pattern];
		if (ids) {
			let plans = prepared.get(generated);
			if (!plans) {
				plans = [];
				prepared.set(generated, plans);
			}
			const id = ids[index];
			if (!plans[id]) {
				const plan = generated.plans[id];
				plans[id] = {
					grouping: [plan[0], plan[1]],
					parts: plan.slice(2).map((id) => generated.tokens[id])
				};
			}
			return plans[id];
		}
	}
	let patterns = cache.get(data);
	if (!patterns) {
		patterns = /* @__PURE__ */ new Map();
		cache.set(data, patterns);
	}
	const key = `${compact ? "compact" : "standard"}:${pattern}`;
	let plans = patterns.get(key);
	if (!plans) {
		plans = compile(pattern, compact);
		patterns.set(key, plans);
	}
	return plans[index];
}
// node_modules/.aspect_rules_js/@formatjs_generated+unicode@0.0.0/node_modules/@formatjs_generated/unicode/regex.js
const S_UNICODE_REGEX = /[\$\+<->\^`\|~\xA2-\xA6\xA8\xA9\xAC\xAE-\xB1\xB4\xB8\xD7\xF7\u02C2-\u02C5\u02D2-\u02DF\u02E5-\u02EB\u02ED\u02EF-\u02FF\u0375\u0384\u0385\u03F6\u0482\u058D-\u058F\u0606-\u0608\u060B\u060E\u060F\u06DE\u06E9\u06FD\u06FE\u07F6\u07FE\u07FF\u0888\u09F2\u09F3\u09FA\u09FB\u0AF1\u0B70\u0BF3-\u0BFA\u0C7F\u0D4F\u0D79\u0E3F\u0F01-\u0F03\u0F13\u0F15-\u0F17\u0F1A-\u0F1F\u0F34\u0F36\u0F38\u0FBE-\u0FC5\u0FC7-\u0FCC\u0FCE\u0FCF\u0FD5-\u0FD8\u109E\u109F\u1390-\u1399\u166D\u17DB\u1940\u19DE-\u19FF\u1B61-\u1B6A\u1B74-\u1B7C\u1FBD\u1FBF-\u1FC1\u1FCD-\u1FCF\u1FDD-\u1FDF\u1FED-\u1FEF\u1FFD\u1FFE\u2044\u2052\u207A-\u207C\u208A-\u208C\u20A0-\u20C1\u2100\u2101\u2103-\u2106\u2108\u2109\u2114\u2116-\u2118\u211E-\u2123\u2125\u2127\u2129\u212E\u213A\u213B\u2140-\u2144\u214A-\u214D\u214F\u218A\u218B\u2190-\u2307\u230C-\u2328\u232B-\u2429\u2440-\u244A\u249C-\u24E9\u2500-\u2767\u2794-\u27C4\u27C7-\u27E5\u27F0-\u2982\u2999-\u29D7\u29DC-\u29FB\u29FE-\u2B73\u2B76-\u2BFF\u2CE5-\u2CEA\u2E50\u2E51\u2E80-\u2E99\u2E9B-\u2EF3\u2F00-\u2FD5\u2FF0-\u2FFF\u3004\u3012\u3013\u3020\u3036\u3037\u303E\u303F\u309B\u309C\u3190\u3191\u3196-\u319F\u31C0-\u31E5\u31EF\u3200-\u321E\u322A-\u3247\u3250\u3260-\u327F\u328A-\u32B0\u32C0-\u33FF\u4DC0-\u4DFF\uA490-\uA4C6\uA700-\uA716\uA720\uA721\uA789\uA78A\uA828-\uA82B\uA836-\uA839\uAA77-\uAA79\uAB5B\uAB6A\uAB6B\uFB29\uFBB2-\uFBD2\uFD40-\uFD4F\uFD90\uFD91\uFDC8-\uFDCF\uFDFC-\uFDFF\uFE62\uFE64-\uFE66\uFE69\uFF04\uFF0B\uFF1C-\uFF1E\uFF3E\uFF40\uFF5C\uFF5E\uFFE0-\uFFE6\uFFE8-\uFFEE\uFFFC\uFFFD]|\uD800[\uDD37-\uDD3F\uDD79-\uDD89\uDD8C-\uDD8E\uDD90-\uDD9C\uDDA0\uDDD0-\uDDFC]|\uD802[\uDC77\uDC78\uDEC8]|\uD803[\uDD8E\uDD8F\uDED1-\uDED8]|\uD805\uDF3F|\uD807[\uDFD5-\uDFF1]|\uD81A[\uDF3C-\uDF3F\uDF45]|\uD82F\uDC9C|\uD833[\uDC00-\uDCEF\uDCFA-\uDCFC\uDD00-\uDEB3\uDEBA-\uDED0\uDEE0-\uDEF0\uDF50-\uDFC3]|\uD834[\uDC00-\uDCF5\uDD00-\uDD26\uDD29-\uDD64\uDD6A-\uDD6C\uDD83\uDD84\uDD8C-\uDDA9\uDDAE-\uDDEA\uDE00-\uDE41\uDE45\uDF00-\uDF56]|\uD835[\uDEC1\uDEDB\uDEFB\uDF15\uDF35\uDF4F\uDF6F\uDF89\uDFA9\uDFC3]|\uD836[\uDC00-\uDDFF\uDE37-\uDE3A\uDE6D-\uDE74\uDE76-\uDE83\uDE85\uDE86]|\uD838[\uDD4F\uDEFF]|\uD83B[\uDCAC\uDCB0\uDD2E\uDEF0\uDEF1]|\uD83C[\uDC00-\uDC2B\uDC30-\uDC93\uDCA0-\uDCAE\uDCB1-\uDCBF\uDCC1-\uDCCF\uDCD1-\uDCF5\uDD0D-\uDDAD\uDDE6-\uDE02\uDE10-\uDE3B\uDE40-\uDE48\uDE50\uDE51\uDE60-\uDE65\uDF00-\uDFFF]|\uD83D[\uDC00-\uDED8\uDEDC-\uDEEC\uDEF0-\uDEFC\uDF00-\uDFD9\uDFE0-\uDFEB\uDFF0]|\uD83E[\uDC00-\uDC0B\uDC10-\uDC47\uDC50-\uDC59\uDC60-\uDC87\uDC90-\uDCAD\uDCB0-\uDCBB\uDCC0\uDCC1\uDCD0-\uDCD8\uDD00-\uDE57\uDE60-\uDE6D\uDE70-\uDE7C\uDE80-\uDE8A\uDE8E-\uDEC6\uDEC8\uDECD-\uDEDC\uDEDF-\uDEEA\uDEEF-\uDEF8\uDF00-\uDF92\uDF94-\uDFEF\uDFFA]/;
// node_modules/.aspect_rules_js/@formatjs_generated+unicode@0.0.0/node_modules/@formatjs_generated/unicode/digit-mapping.js
const digitMapping = {
	"adlm": [
		"𞥐",
		"𞥑",
		"𞥒",
		"𞥓",
		"𞥔",
		"𞥕",
		"𞥖",
		"𞥗",
		"𞥘",
		"𞥙"
	],
	"ahom": [
		"𑜰",
		"𑜱",
		"𑜲",
		"𑜳",
		"𑜴",
		"𑜵",
		"𑜶",
		"𑜷",
		"𑜸",
		"𑜹"
	],
	"arab": [
		"٠",
		"١",
		"٢",
		"٣",
		"٤",
		"٥",
		"٦",
		"٧",
		"٨",
		"٩"
	],
	"arabext": [
		"۰",
		"۱",
		"۲",
		"۳",
		"۴",
		"۵",
		"۶",
		"۷",
		"۸",
		"۹"
	],
	"bali": [
		"᭐",
		"᭑",
		"᭒",
		"᭓",
		"᭔",
		"᭕",
		"᭖",
		"᭗",
		"᭘",
		"᭙"
	],
	"beng": [
		"০",
		"১",
		"২",
		"৩",
		"৪",
		"৫",
		"৬",
		"৭",
		"৮",
		"৯"
	],
	"bhks": [
		"𑱐",
		"𑱑",
		"𑱒",
		"𑱓",
		"𑱔",
		"𑱕",
		"𑱖",
		"𑱗",
		"𑱘",
		"𑱙"
	],
	"brah": [
		"𑁦",
		"𑁧",
		"𑁨",
		"𑁩",
		"𑁪",
		"𑁫",
		"𑁬",
		"𑁭",
		"𑁮",
		"𑁯"
	],
	"cakm": [
		"𑄶",
		"𑄷",
		"𑄸",
		"𑄹",
		"𑄺",
		"𑄻",
		"𑄼",
		"𑄽",
		"𑄾",
		"𑄿"
	],
	"cham": [
		"꩐",
		"꩑",
		"꩒",
		"꩓",
		"꩔",
		"꩕",
		"꩖",
		"꩗",
		"꩘",
		"꩙"
	],
	"deva": [
		"०",
		"१",
		"२",
		"३",
		"४",
		"५",
		"६",
		"७",
		"८",
		"९"
	],
	"diak": [
		"𑥐",
		"𑥑",
		"𑥒",
		"𑥓",
		"𑥔",
		"𑥕",
		"𑥖",
		"𑥗",
		"𑥘",
		"𑥙"
	],
	"fullwide": [
		"０",
		"１",
		"２",
		"３",
		"４",
		"５",
		"６",
		"７",
		"８",
		"９"
	],
	"gara": [
		"𐵀",
		"𐵁",
		"𐵂",
		"𐵃",
		"𐵄",
		"𐵅",
		"𐵆",
		"𐵇",
		"𐵈",
		"𐵉"
	],
	"gong": [
		"𑶠",
		"𑶡",
		"𑶢",
		"𑶣",
		"𑶤",
		"𑶥",
		"𑶦",
		"𑶧",
		"𑶨",
		"𑶩"
	],
	"gonm": [
		"𑵐",
		"𑵑",
		"𑵒",
		"𑵓",
		"𑵔",
		"𑵕",
		"𑵖",
		"𑵗",
		"𑵘",
		"𑵙"
	],
	"gujr": [
		"૦",
		"૧",
		"૨",
		"૩",
		"૪",
		"૫",
		"૬",
		"૭",
		"૮",
		"૯"
	],
	"gukh": [
		"𖄰",
		"𖄱",
		"𖄲",
		"𖄳",
		"𖄴",
		"𖄵",
		"𖄶",
		"𖄷",
		"𖄸",
		"𖄹"
	],
	"guru": [
		"੦",
		"੧",
		"੨",
		"੩",
		"੪",
		"੫",
		"੬",
		"੭",
		"੮",
		"੯"
	],
	"hanidec": [
		"〇",
		"一",
		"二",
		"三",
		"四",
		"五",
		"六",
		"七",
		"八",
		"九"
	],
	"hmng": [
		"𖭐",
		"𖭑",
		"𖭒",
		"𖭓",
		"𖭔",
		"𖭕",
		"𖭖",
		"𖭗",
		"𖭘",
		"𖭙"
	],
	"hmnp": [
		"𞅀",
		"𞅁",
		"𞅂",
		"𞅃",
		"𞅄",
		"𞅅",
		"𞅆",
		"𞅇",
		"𞅈",
		"𞅉"
	],
	"java": [
		"꧐",
		"꧑",
		"꧒",
		"꧓",
		"꧔",
		"꧕",
		"꧖",
		"꧗",
		"꧘",
		"꧙"
	],
	"kali": [
		"꤀",
		"꤁",
		"꤂",
		"꤃",
		"꤄",
		"꤅",
		"꤆",
		"꤇",
		"꤈",
		"꤉"
	],
	"kawi": [
		"𑽐",
		"𑽑",
		"𑽒",
		"𑽓",
		"𑽔",
		"𑽕",
		"𑽖",
		"𑽗",
		"𑽘",
		"𑽙"
	],
	"khmr": [
		"០",
		"១",
		"២",
		"៣",
		"៤",
		"៥",
		"៦",
		"៧",
		"៨",
		"៩"
	],
	"knda": [
		"೦",
		"೧",
		"೨",
		"೩",
		"೪",
		"೫",
		"೬",
		"೭",
		"೮",
		"೯"
	],
	"krai": [
		"𖵰",
		"𖵱",
		"𖵲",
		"𖵳",
		"𖵴",
		"𖵵",
		"𖵶",
		"𖵷",
		"𖵸",
		"𖵹"
	],
	"lana": [
		"᪀",
		"᪁",
		"᪂",
		"᪃",
		"᪄",
		"᪅",
		"᪆",
		"᪇",
		"᪈",
		"᪉"
	],
	"lanatham": [
		"᪐",
		"᪑",
		"᪒",
		"᪓",
		"᪔",
		"᪕",
		"᪖",
		"᪗",
		"᪘",
		"᪙"
	],
	"laoo": [
		"໐",
		"໑",
		"໒",
		"໓",
		"໔",
		"໕",
		"໖",
		"໗",
		"໘",
		"໙"
	],
	"lepc": [
		"᱀",
		"᱁",
		"᱂",
		"᱃",
		"᱄",
		"᱅",
		"᱆",
		"᱇",
		"᱈",
		"᱉"
	],
	"limb": [
		"᥆",
		"᥇",
		"᥈",
		"᥉",
		"᥊",
		"᥋",
		"᥌",
		"᥍",
		"᥎",
		"᥏"
	],
	"mathbold": [
		"𝟎",
		"𝟏",
		"𝟐",
		"𝟑",
		"𝟒",
		"𝟓",
		"𝟔",
		"𝟕",
		"𝟖",
		"𝟗"
	],
	"mathdbl": [
		"𝟘",
		"𝟙",
		"𝟚",
		"𝟛",
		"𝟜",
		"𝟝",
		"𝟞",
		"𝟟",
		"𝟠",
		"𝟡"
	],
	"mathmono": [
		"𝟶",
		"𝟷",
		"𝟸",
		"𝟹",
		"𝟺",
		"𝟻",
		"𝟼",
		"𝟽",
		"𝟾",
		"𝟿"
	],
	"mathsanb": [
		"𝟬",
		"𝟭",
		"𝟮",
		"𝟯",
		"𝟰",
		"𝟱",
		"𝟲",
		"𝟳",
		"𝟴",
		"𝟵"
	],
	"mathsans": [
		"𝟢",
		"𝟣",
		"𝟤",
		"𝟥",
		"𝟦",
		"𝟧",
		"𝟨",
		"𝟩",
		"𝟪",
		"𝟫"
	],
	"mlym": [
		"൦",
		"൧",
		"൨",
		"൩",
		"൪",
		"൫",
		"൬",
		"൭",
		"൮",
		"൯"
	],
	"modi": [
		"𑙐",
		"𑙑",
		"𑙒",
		"𑙓",
		"𑙔",
		"𑙕",
		"𑙖",
		"𑙗",
		"𑙘",
		"𑙙"
	],
	"mong": [
		"᠐",
		"᠑",
		"᠒",
		"᠓",
		"᠔",
		"᠕",
		"᠖",
		"᠗",
		"᠘",
		"᠙"
	],
	"mroo": [
		"𖩠",
		"𖩡",
		"𖩢",
		"𖩣",
		"𖩤",
		"𖩥",
		"𖩦",
		"𖩧",
		"𖩨",
		"𖩩"
	],
	"mtei": [
		"꯰",
		"꯱",
		"꯲",
		"꯳",
		"꯴",
		"꯵",
		"꯶",
		"꯷",
		"꯸",
		"꯹"
	],
	"mymr": [
		"၀",
		"၁",
		"၂",
		"၃",
		"၄",
		"၅",
		"၆",
		"၇",
		"၈",
		"၉"
	],
	"mymrepka": [
		"𑛚",
		"𑛛",
		"𑛜",
		"𑛝",
		"𑛞",
		"𑛟",
		"𑛠",
		"𑛡",
		"𑛢",
		"𑛣"
	],
	"mymrpao": [
		"𑛐",
		"𑛑",
		"𑛒",
		"𑛓",
		"𑛔",
		"𑛕",
		"𑛖",
		"𑛗",
		"𑛘",
		"𑛙"
	],
	"mymrshan": [
		"႐",
		"႑",
		"႒",
		"႓",
		"႔",
		"႕",
		"႖",
		"႗",
		"႘",
		"႙"
	],
	"mymrtlng": [
		"꧰",
		"꧱",
		"꧲",
		"꧳",
		"꧴",
		"꧵",
		"꧶",
		"꧷",
		"꧸",
		"꧹"
	],
	"nagm": [
		"𞓰",
		"𞓱",
		"𞓲",
		"𞓳",
		"𞓴",
		"𞓵",
		"𞓶",
		"𞓷",
		"𞓸",
		"𞓹"
	],
	"newa": [
		"𑑐",
		"𑑑",
		"𑑒",
		"𑑓",
		"𑑔",
		"𑑕",
		"𑑖",
		"𑑗",
		"𑑘",
		"𑑙"
	],
	"nkoo": [
		"߀",
		"߁",
		"߂",
		"߃",
		"߄",
		"߅",
		"߆",
		"߇",
		"߈",
		"߉"
	],
	"olck": [
		"᱐",
		"᱑",
		"᱒",
		"᱓",
		"᱔",
		"᱕",
		"᱖",
		"᱗",
		"᱘",
		"᱙"
	],
	"onao": [
		"𞗱",
		"𞗲",
		"𞗳",
		"𞗴",
		"𞗵",
		"𞗶",
		"𞗷",
		"𞗸",
		"𞗹",
		"𞗺"
	],
	"orya": [
		"୦",
		"୧",
		"୨",
		"୩",
		"୪",
		"୫",
		"୬",
		"୭",
		"୮",
		"୯"
	],
	"osma": [
		"𐒠",
		"𐒡",
		"𐒢",
		"𐒣",
		"𐒤",
		"𐒥",
		"𐒦",
		"𐒧",
		"𐒨",
		"𐒩"
	],
	"outlined": [
		"𜳰",
		"𜳱",
		"𜳲",
		"𜳳",
		"𜳴",
		"𜳵",
		"𜳶",
		"𜳷",
		"𜳸",
		"𜳹"
	],
	"rohg": [
		"𐴰",
		"𐴱",
		"𐴲",
		"𐴳",
		"𐴴",
		"𐴵",
		"𐴶",
		"𐴷",
		"𐴸",
		"𐴹"
	],
	"saur": [
		"꣐",
		"꣑",
		"꣒",
		"꣓",
		"꣔",
		"꣕",
		"꣖",
		"꣗",
		"꣘",
		"꣙"
	],
	"segment": [
		"🯰",
		"🯱",
		"🯲",
		"🯳",
		"🯴",
		"🯵",
		"🯶",
		"🯷",
		"🯸",
		"🯹"
	],
	"shrd": [
		"𑇐",
		"𑇑",
		"𑇒",
		"𑇓",
		"𑇔",
		"𑇕",
		"𑇖",
		"𑇗",
		"𑇘",
		"𑇙"
	],
	"sind": [
		"𑋰",
		"𑋱",
		"𑋲",
		"𑋳",
		"𑋴",
		"𑋵",
		"𑋶",
		"𑋷",
		"𑋸",
		"𑋹"
	],
	"sinh": [
		"෦",
		"෧",
		"෨",
		"෩",
		"෪",
		"෫",
		"෬",
		"෭",
		"෮",
		"෯"
	],
	"sora": [
		"𑃰",
		"𑃱",
		"𑃲",
		"𑃳",
		"𑃴",
		"𑃵",
		"𑃶",
		"𑃷",
		"𑃸",
		"𑃹"
	],
	"sund": [
		"᮰",
		"᮱",
		"᮲",
		"᮳",
		"᮴",
		"᮵",
		"᮶",
		"᮷",
		"᮸",
		"᮹"
	],
	"sunu": [
		"𑯰",
		"𑯱",
		"𑯲",
		"𑯳",
		"𑯴",
		"𑯵",
		"𑯶",
		"𑯷",
		"𑯸",
		"𑯹"
	],
	"takr": [
		"𑛀",
		"𑛁",
		"𑛂",
		"𑛃",
		"𑛄",
		"𑛅",
		"𑛆",
		"𑛇",
		"𑛈",
		"𑛉"
	],
	"talu": [
		"᧐",
		"᧑",
		"᧒",
		"᧓",
		"᧔",
		"᧕",
		"᧖",
		"᧗",
		"᧘",
		"᧙"
	],
	"tamldec": [
		"௦",
		"௧",
		"௨",
		"௩",
		"௪",
		"௫",
		"௬",
		"௭",
		"௮",
		"௯"
	],
	"telu": [
		"౦",
		"౧",
		"౨",
		"౩",
		"౪",
		"౫",
		"౬",
		"౭",
		"౮",
		"౯"
	],
	"thai": [
		"๐",
		"๑",
		"๒",
		"๓",
		"๔",
		"๕",
		"๖",
		"๗",
		"๘",
		"๙"
	],
	"tibt": [
		"༠",
		"༡",
		"༢",
		"༣",
		"༤",
		"༥",
		"༦",
		"༧",
		"༨",
		"༩"
	],
	"tirh": [
		"𑓐",
		"𑓑",
		"𑓒",
		"𑓓",
		"𑓔",
		"𑓕",
		"𑓖",
		"𑓗",
		"𑓘",
		"𑓙"
	],
	"tnsa": [
		"𖫀",
		"𖫁",
		"𖫂",
		"𖫃",
		"𖫄",
		"𖫅",
		"𖫆",
		"𖫇",
		"𖫈",
		"𖫉"
	],
	"tols": [
		"𑷠",
		"𑷡",
		"𑷢",
		"𑷣",
		"𑷤",
		"𑷥",
		"𑷦",
		"𑷧",
		"𑷨",
		"𑷩"
	],
	"vaii": [
		"꘠",
		"꘡",
		"꘢",
		"꘣",
		"꘤",
		"꘥",
		"꘦",
		"꘧",
		"꘨",
		"꘩"
	],
	"wara": [
		"𑣠",
		"𑣡",
		"𑣢",
		"𑣣",
		"𑣤",
		"𑣥",
		"𑣦",
		"𑣧",
		"𑣨",
		"𑣩"
	],
	"wcho": [
		"𞋰",
		"𞋱",
		"𞋲",
		"𞋳",
		"𞋴",
		"𞋵",
		"𞋶",
		"𞋷",
		"𞋸",
		"𞋹"
	]
};
// packages/ecma402-abstract/NumberFormat/format_to_parts.js
const CARET_S_UNICODE_REGEX = new RegExp(`^${S_UNICODE_REGEX.source}`);
const S_DOLLAR_UNICODE_REGEX = new RegExp(`${S_UNICODE_REGEX.source}$`);
function formatToParts$1(numberResult, data, pl, options, approximately = false) {
	const { sign, exponent, magnitude } = numberResult;
	const { notation, style, numberingSystem } = options;
	const defaultNumberingSystem = data.numbers.nu[0];
	const symbols = data.numbers.symbols[numberingSystem] || data.numbers.symbols[defaultNumberingSystem];
	approximately = approximately && !!symbols.approximatelySign;
	let compactNumberPattern = null;
	if (notation === "compact" && magnitude) compactNumberPattern = getCompactDisplayPattern(numberResult, pl, data, style, options.compactDisplay, options.currencyDisplay, numberingSystem);
	let nonNameCurrencyPart;
	if (style === "currency" && options.currencyDisplay !== "name") {
		const byCurrencyDisplay = data.currencies[options.currency];
		if (byCurrencyDisplay) switch (options.currencyDisplay) {
			case "code":
				nonNameCurrencyPart = options.currency;
				break;
			case "symbol":
				nonNameCurrencyPart = byCurrencyDisplay.symbol;
				break;
			default: nonNameCurrencyPart = byCurrencyDisplay.narrow;
		}
		else nonNameCurrencyPart = options.currency;
	}
	let numberPattern;
	if (!compactNumberPattern) {
		if (style === "decimal" || style === "unit" || style === "currency" && options.currencyDisplay === "name") numberPattern = (data.numbers.decimal[numberingSystem] || data.numbers.decimal[defaultNumberingSystem]).standard;
		else if (style === "currency") numberPattern = (data.numbers.currency[numberingSystem] || data.numbers.currency[defaultNumberingSystem])[options.currencySign];
		else numberPattern = data.numbers.percent[numberingSystem] || data.numbers.percent[defaultNumberingSystem];
	} else numberPattern = compactNumberPattern;
	const plan = getNumberPattern(data.numbers, numberPattern, !!compactNumberPattern, sign, approximately);
	const spacing = style === "currency" && options.currencyDisplay !== "name" ? (data.numbers.currency[numberingSystem] || data.numbers.currency[defaultNumberingSystem]).currencySpacing : void 0;
	const beforeCurrency = spacing?.beforeInsertBetween && !CARET_S_UNICODE_REGEX.test(nonNameCurrencyPart);
	const afterCurrency = spacing?.afterInsertBetween && !S_DOLLAR_UNICODE_REGEX.test(nonNameCurrencyPart);
	let insertedBefore = false;
	let insertedAfter = false;
	const numberParts = [];
	for (const [index, [type, value]] of plan.parts.entries()) switch (type) {
		case "number":
			numberParts.push(...partitionNumberIntoParts(symbols, numberResult, notation, exponent, numberingSystem, !compactNumberPattern && (options.useGrouping ?? true), plan.grouping, data.numbers.minimumGroupingDigits ?? 1, style));
			break;
		case "currency":
			if (!insertedBefore && beforeCurrency && plan.parts[index - 1]?.[0] === "number") {
				numberParts.push({
					type: "literal",
					value: spacing.beforeInsertBetween
				});
				insertedBefore = true;
			}
			numberParts.push({
				type: "currency",
				value: nonNameCurrencyPart
			});
			if (!insertedAfter && afterCurrency && plan.parts[index + 1]?.[0] === "number") {
				numberParts.push({
					type: "literal",
					value: spacing.afterInsertBetween
				});
				insertedAfter = true;
			}
			break;
		case "approximatelySign":
		case "minusSign":
		case "plusSign":
		case "percentSign":
			numberParts.push({
				type,
				value: symbols[type]
			});
			break;
		default: numberParts.push({
			type,
			value
		});
	}
	switch (style) {
		case "currency": if (options.currencyDisplay === "name") {
			const unitPattern = (data.numbers.currency[numberingSystem] || data.numbers.currency[defaultNumberingSystem]).unitPattern;
			let unitName;
			const currencyNameData = data.currencies[options.currency];
			if (currencyNameData) unitName = selectPlural(pl, numberResult.roundedNumber.times(getPowerOf10(exponent)).toNumber(), currencyNameData.displayName) || options.currency;
			else unitName = options.currency;
			const unitPatternParts = unitPattern.split(/(\{[01]\})/g);
			const result = [];
			for (const part of unitPatternParts) switch (part) {
				case "{0}":
					result.push(...numberParts);
					break;
				case "{1}":
					result.push({
						type: "currency",
						value: unitName
					});
					break;
				default: if (part) result.push({
					type: "literal",
					value: part
				});
			}
			return result;
		} else return numberParts;
		case "unit": {
			const { unit, unitDisplay } = options;
			let unitData = data.units.simple[unit];
			let unitPattern;
			if (unitData) unitPattern = selectPlural(pl, numberResult.roundedNumber.times(getPowerOf10(exponent)).toNumber(), data.units.simple[unit][unitDisplay]);
			else {
				const [numeratorUnit, denominatorUnit] = unit.split("-per-");
				unitData = data.units.simple[numeratorUnit];
				const numeratorUnitPattern = selectPlural(pl, numberResult.roundedNumber.times(getPowerOf10(exponent)).toNumber(), data.units.simple[numeratorUnit][unitDisplay]);
				const perUnitPattern = data.units.simple[denominatorUnit].perUnit[unitDisplay];
				if (perUnitPattern) unitPattern = perUnitPattern.replace("{0}", numeratorUnitPattern);
				else {
					const perPattern = data.units.compound.per[unitDisplay];
					const denominatorPattern = selectPlural(pl, 1, data.units.simple[denominatorUnit][unitDisplay]);
					unitPattern = unitPattern = perPattern.replace("{0}", numeratorUnitPattern).replace("{1}", denominatorPattern.replace("{0}", ""));
				}
			}
			const result = [];
			for (const part of unitPattern.split(/(\s*\{0\}\s*)/)) {
				const interpolateMatch = /^(\s*)\{0\}(\s*)$/.exec(part);
				if (interpolateMatch) {
					if (interpolateMatch[1]) result.push({
						type: "literal",
						value: interpolateMatch[1]
					});
					result.push(...numberParts);
					if (interpolateMatch[2]) result.push({
						type: "literal",
						value: interpolateMatch[2]
					});
				} else if (part) result.push({
					type: "unit",
					value: part
				});
			}
			return result;
		}
		default: return numberParts;
	}
}
function partitionNumberIntoParts(symbols, numberResult, notation, exponent, numberingSystem, useGrouping, grouping, minimumGroupingDigits, style) {
	const result = [];
	let { formattedString: n, roundedNumber: x } = numberResult;
	if (x.isNaN()) return [{
		type: "nan",
		value: n
	}];
	else if (!x.isFinite()) return [{
		type: "infinity",
		value: n
	}];
	const asciiDecimalSepIndex = n.indexOf(".");
	const integerDigitCount = asciiDecimalSepIndex < 0 ? n.length : asciiDecimalSepIndex;
	const digitReplacementTable = digitMapping[numberingSystem];
	if (digitReplacementTable) n = n.replace(/\d/g, (digit) => digitReplacementTable[+digit] || digit);
	const decimalSepIndex = n.indexOf(".");
	let integer;
	let fraction;
	if (decimalSepIndex > 0) {
		integer = n.slice(0, decimalSepIndex);
		fraction = n.slice(decimalSepIndex + 1);
	} else integer = n;
	const [primaryGroupingSize, secondaryGroupingSize] = grouping;
	if (Boolean(useGrouping) && (useGrouping === "always" || integerDigitCount >= primaryGroupingSize + (useGrouping === "min2" ? 2 : minimumGroupingDigits))) {
		const groupSepSymbol = style === "currency" && symbols.currencyGroup != null ? symbols.currencyGroup : symbols.group;
		const groups = [];
		const codePoints = integer.length === integerDigitCount ? void 0 : Array.from(integer);
		let end = integerDigitCount;
		let groupSize = primaryGroupingSize;
		while (end > 0) {
			const start = Math.max(0, end - groupSize);
			groups.push(codePoints ? codePoints.slice(start, end).join("") : integer.slice(start, end));
			end = start;
			groupSize = secondaryGroupingSize;
		}
		while (groups.length > 0) {
			const integerGroup = groups.pop();
			result.push({
				type: "integer",
				value: integerGroup
			});
			if (groups.length > 0) result.push({
				type: "group",
				value: groupSepSymbol
			});
		}
	} else result.push({
		type: "integer",
		value: integer
	});
	if (fraction !== void 0) {
		const decimalSepSymbol = style === "currency" && symbols.currencyDecimal != null ? symbols.currencyDecimal : symbols.decimal;
		result.push({
			type: "decimal",
			value: decimalSepSymbol
		}, {
			type: "fraction",
			value: fraction
		});
	}
	if ((notation === "scientific" || notation === "engineering") && x.isFinite()) {
		result.push({
			type: "exponentSeparator",
			value: symbols.exponential
		});
		if (exponent < 0) {
			result.push({
				type: "exponentMinusSign",
				value: symbols.minusSign
			});
			exponent = -exponent;
		}
		const exponentDigits = String(exponent);
		result.push({
			type: "exponentInteger",
			value: digitReplacementTable ? exponentDigits.replace(/\d/g, (digit) => digitReplacementTable[+digit] || digit) : exponentDigits
		});
	}
	return result;
}
function getCompactDisplayPattern(numberResult, pl, data, style, compactDisplay, currencyDisplay, numberingSystem) {
	const { roundedNumber, magnitude } = numberResult;
	if (magnitude < 0) return null;
	const defaultNumberingSystem = data.numbers.nu[0];
	const currency = data.numbers.currency[numberingSystem] || data.numbers.currency[defaultNumberingSystem];
	const decimal = data.numbers.decimal[numberingSystem] || data.numbers.decimal[defaultNumberingSystem];
	const entry = getCompactPattern(style === "currency" && currencyDisplay !== "name" ? currency.short : decimal[compactDisplay], magnitude);
	if (!entry) return null;
	const pattern = selectPlural(pl, roundedNumber.toNumber(), entry.rules);
	if (pattern === "0") return null;
	return pattern;
}
function selectPlural(pl, x, rules) {
	return rules[pl.select(x)] || rules.other;
}
// packages/ecma402-abstract/NumberFormat/PartitionNumberPattern.js
/**
* https://tc39.es/ecma402/#sec-partitionnumberpattern
*/
function PartitionNumberPattern(internalSlots, _x, approximately = false) {
	let x = _x;
	let magnitude = 0;
	const { pl, dataLocaleData, numberingSystem } = internalSlots;
	const symbols = dataLocaleData.numbers.symbols[numberingSystem] || dataLocaleData.numbers.symbols[dataLocaleData.numbers.nu[0]];
	let exponent = 0;
	let n;
	if (x.isNaN()) n = symbols.nan;
	else if (!x.isFinite()) n = symbols.infinity;
	else {
		let preview;
		if (!x.isZero()) {
			invariant$1(x.isFinite(), "Input must be a mathematical value");
			if (internalSlots.style == "percent") x = x.times(100);
			if (internalSlots.notation !== "standard") {
				[exponent, magnitude, preview] = ComputeExponent(internalSlots, x);
				if (!preview) x = x.times(getPowerOf10(-exponent));
			}
		}
		const formatNumberResult = preview ?? FormatNumericToString(internalSlots, x);
		n = formatNumberResult.formattedString;
		x = formatNumberResult.roundedNumber;
	}
	let sign;
	const signDisplay = internalSlots.signDisplay;
	switch (signDisplay) {
		case "never":
			sign = 0;
			break;
		case "auto":
			if (x.isPositive() || x.isNaN()) sign = 0;
			else sign = -1;
			break;
		case "always":
			if (x.isPositive() || x.isNaN()) sign = 1;
			else sign = -1;
			break;
		case "exceptZero":
			if (x.isZero() || x.isNaN()) sign = 0;
			else if (x.isNegative()) sign = -1;
			else sign = 1;
			break;
		default:
			invariant$1(signDisplay === "negative", "signDisplay must be \"negative\"");
			if (x.isNegative() && !x.isZero()) sign = -1;
			else sign = 0;
	}
	return formatToParts$1({
		roundedNumber: x,
		formattedString: n,
		exponent,
		magnitude,
		sign
	}, internalSlots.dataLocaleData, pl, internalSlots, approximately);
}
// packages/ecma402-abstract/NumberFormat/FormatNumeric.js
function FormatNumeric(internalSlots, x) {
	return PartitionNumberPattern(internalSlots, x).map((p) => p.value).join("");
}
// packages/ecma402-abstract/NumberFormat/CollapseNumberRange.js
const AFFIX_TYPES = /* @__PURE__ */ new Set([
	"unit",
	"minusSign",
	"plusSign",
	"percentSign",
	"currency",
	"literal"
]);
const DIGIT_TYPES = /* @__PURE__ */ new Set([
	"integer",
	"fraction",
	"exponentInteger"
]);
function affixLength(parts, fromEnd) {
	let length = 0;
	while (length < parts.length) {
		const part = parts[fromEnd ? parts.length - length - 1 : length];
		if (!AFFIX_TYPES.has(part.type)) break;
		length++;
	}
	return length;
}
function canCollapse(a, b, sharedSuffix = false) {
	return a.length === b.length && a.some((part) => part.type !== "literal") && a.every((part, i) => part.type === b[i].type && part.value === b[i].value) && (Array.from(a.map((part) => part.value).join("")).length > 1 || sharedSuffix && a.length === 1 && (a[0].type === "plusSign" || a[0].type === "minusSign"));
}
function CollapseNumberRange(_numberFormat, result, _options) {
	const separatorIndex = result.findIndex((part) => part.source === "shared");
	if (separatorIndex < 0) return result;
	const start = result.slice(0, separatorIndex);
	const end = result.slice(separatorIndex + 1);
	const separator = { ...result[separatorIndex] };
	const prefix = [];
	const suffix = [];
	const startPrefix = start.slice(0, affixLength(start, false));
	const endPrefix = end.slice(0, affixLength(end, false));
	const startSuffixLength = affixLength(start, true);
	const endSuffixLength = affixLength(end, true);
	const startSuffix = start.slice(start.length - startSuffixLength);
	const collapseSuffix = canCollapse(startSuffix, end.slice(end.length - endSuffixLength));
	if (canCollapse(startPrefix, endPrefix, collapseSuffix && startSuffix.some((part) => part.type === "currency" || part.type === "unit" || part.type === "percentSign"))) {
		prefix.push(...start.splice(0, startPrefix.length));
		end.splice(0, endPrefix.length);
	}
	if (collapseSuffix) {
		start.splice(start.length - startSuffixLength);
		suffix.push(...end.splice(end.length - endSuffixLength));
	}
	for (const part of [...prefix, ...suffix]) part.source = "shared";
	if (start.length && end.length && (!DIGIT_TYPES.has(start[start.length - 1].type) || !DIGIT_TYPES.has(end[0].type))) {
		if (!separator.value || separator.value.charAt(0).trim()) separator.value = ` ${separator.value}`;
		if (separator.value.charAt(separator.value.length - 1).trim()) separator.value += " ";
	}
	return [
		...prefix,
		...start,
		separator,
		...end,
		...suffix
	];
}
// packages/ecma402-abstract/NumberFormat/FormatApproximately.js
function FormatApproximately(internalSlots, x) {
	return PartitionNumberPattern(internalSlots, x, true);
}
// packages/ecma402-abstract/NumberFormat/PartitionNumberRangePattern.js
/**
* https://tc39.es/ecma402/#sec-partitionnumberrangepattern
*/
function PartitionNumberRangePattern(numberFormat, x, y, { getInternalSlots }) {
	invariant$1(!x.isNaN() && !y.isNaN(), "Input must be a number", RangeError);
	const internalSlots = getInternalSlots(numberFormat);
	const xResult = PartitionNumberPattern(internalSlots, x);
	const yResult = PartitionNumberPattern(internalSlots, y);
	if (xResult.map((part) => part.value).join("") === yResult.map((part) => part.value).join("")) {
		const appxResult = FormatApproximately(internalSlots, x);
		appxResult.forEach((el) => {
			el.source = "shared";
		});
		return appxResult;
	}
	let result = [];
	xResult.forEach((el) => {
		el.source = "startRange";
		result.push(el);
	});
	const rangeSeparator = internalSlots.dataLocaleData.numbers.symbols[internalSlots.numberingSystem].rangeSign;
	result.push({
		type: "literal",
		value: rangeSeparator,
		source: "shared"
	});
	yResult.forEach((el) => {
		el.source = "endRange";
		result.push(el);
	});
	return CollapseNumberRange(numberFormat, result, { getInternalSlots });
}
// packages/ecma402-abstract/NumberFormat/FormatNumericRange.js
/**
* https://tc39.es/ecma402/#sec-formatnumericrange
*/
function FormatNumericRange(numberFormat, x, y, { getInternalSlots }) {
	return PartitionNumberRangePattern(numberFormat, x, y, { getInternalSlots }).map((part) => part.value).join("");
}
// packages/ecma402-abstract/NumberFormat/FormatNumericRangeToParts.js
/**
* https://tc39.es/ecma402/#sec-formatnumericrangetoparts
*/
function FormatNumericRangeToParts(numberFormat, x, y, { getInternalSlots }) {
	return PartitionNumberRangePattern(numberFormat, x, y, { getInternalSlots }).map((part) => ({
		type: part.type,
		value: part.value,
		source: part.source
	}));
}
// packages/ecma262-abstract/ArrayCreate.js
/**
* https://www.ecma-international.org/ecma-262/11.0/index.html#sec-arraycreate
*/
function ArrayCreate(len) {
	return Array.from({ length: len });
}
// packages/ecma402-abstract/NumberFormat/FormatNumericToParts.js
function FormatNumericToParts(nf, x, implDetails) {
	const parts = PartitionNumberPattern(implDetails.getInternalSlots(nf), x);
	const result = ArrayCreate(0);
	for (const part of parts) result.push({
		type: part.type,
		value: part.value
	});
	return result;
}
// packages/ecma402-abstract/IsUnicodeLocaleIdentifierType.js
/** Tests the Unicode locale identifier `type` grammar, not locale support. */
function IsUnicodeLocaleIdentifierType(value) {
	return /^[a-z0-9]{3,8}(-[a-z0-9]{3,8})*(?![\s\S])/i.test(value);
}
// packages/ecma262-abstract/ToObject.js
/**
* https://tc39.es/ecma262/#sec-toobject
*/
function ToObject(arg) {
	if (arg == null) throw new TypeError("undefined/null cannot be converted to object");
	return Object(arg);
}
// packages/ecma402-abstract/CoerceOptionsToObject.js
/**
* https://tc39.es/ecma402/#sec-coerceoptionstoobject
* @param options
* @returns
*/
function CoerceOptionsToObject(options) {
	if (typeof options === "undefined") return Object.create(null);
	return ToObject(options);
}
// packages/ecma262-abstract/ToString.js
/**
* https://tc39.es/ecma262/#sec-tostring
*/
function ToString(o) {
	if (typeof o === "symbol") throw TypeError("Cannot convert a Symbol value to a string");
	return String(o);
}
// packages/ecma402-abstract/GetOption.js
/**
* https://tc39.es/ecma402/#sec-getoption
* @param opts
* @param prop
* @param type
* @param values
* @param fallback
*/
function GetOption(opts, prop, type, values, fallback) {
	if (opts === null || typeof opts !== "object" && typeof opts !== "function") throw new TypeError("Options must be an object");
	let value = opts[prop];
	if (value !== void 0) {
		if (type !== "boolean" && type !== "string") throw new TypeError("invalid type");
		if (type === "boolean") value = Boolean(value);
		if (type === "string") value = ToString(value);
		if (values !== void 0 && !values.filter((val) => val == value).length) throw new RangeError(`${value} is not within ${values.join(", ")}`);
		return value;
	}
	return fallback;
}
// packages/ecma402-abstract/GetStringOrBooleanOption.js
/**
* https://tc39.es/ecma402/#sec-getstringorbooleanoption
* @param opts
* @param prop
* @param values
* @param trueValue
* @param falsyValue
* @param fallback
*/
function GetStringOrBooleanOption(opts, prop, values, trueValue, falsyValue, fallback) {
	let value = opts[prop];
	if (value === void 0) return fallback;
	if (value === true) return trueValue;
	if (Boolean(value) === false) return falsyValue;
	value = ToString(value);
	if (value === "true" || value === "false") return fallback;
	if ((values || []).indexOf(value) === -1) throw new RangeError(`Invalid value ${value}`);
	return value;
}
// packages/ecma262-abstract/HasOwnProperty.js
/**
* https://www.ecma-international.org/ecma-262/11.0/index.html#sec-hasownproperty
*/
function HasOwnProperty(o, prop) {
	return Object.prototype.hasOwnProperty.call(o, prop);
}
// packages/ecma402-abstract/NumberFormat/CurrencyDigits.js
/**
* https://tc39.es/ecma402/#sec-currencydigits
*/
function CurrencyDigits(c, { currencyDigitsData }) {
	return HasOwnProperty(currencyDigitsData, c) ? currencyDigitsData[c] : 2;
}
// packages/ecma402-abstract/DefaultNumberOption.js
/**
* ECMA-402 §9.2.13 DefaultNumberOption, step 2.
* https://tc39.es/ecma402/#sec-defaultnumberoption
* https://github.com/tc39/ecma402/blob/b1c961988b9a07894b1dc3dc2b5626ea48387d61/spec/negotiation.html#L437
* @param val
* @param min
* @param max
* @param fallback
*/
function DefaultNumberOption(inputVal, min, max, fallback) {
	if (inputVal === void 0) return fallback;
	const val = +inputVal;
	if (isNaN(val) || val < min || val > max) throw new RangeError(`${val} is outside of range [${min}, ${max}]`);
	return Math.floor(val);
}
// packages/ecma402-abstract/GetNumberOption.js
/**
* https://tc39.es/ecma402/#sec-getnumberoption
* @param options
* @param property
* @param min
* @param max
* @param fallback
*/
function GetNumberOption(options, property, minimum, maximum, fallback) {
	const val = options[property];
	return DefaultNumberOption(val, minimum, maximum, fallback);
}
// packages/ecma402-abstract/NumberFormat/SetNumberFormatDigitOptions.js
const VALID_ROUNDING_INCREMENTS = /* @__PURE__ */ new Set([
	1,
	2,
	5,
	10,
	20,
	25,
	50,
	100,
	200,
	250,
	500,
	1e3,
	2e3,
	2500,
	5e3
]);
/**
* https://tc39.es/ecma402/#sec-setnfdigitoptions
*/
function SetNumberFormatDigitOptions(internalSlots, opts, mnfdDefault, mxfdDefault, notation) {
	const mnid = GetNumberOption(opts, "minimumIntegerDigits", 1, 21, 1);
	let mnfd = opts.minimumFractionDigits;
	let mxfd = opts.maximumFractionDigits;
	let mnsd = opts.minimumSignificantDigits;
	let mxsd = opts.maximumSignificantDigits;
	internalSlots.minimumIntegerDigits = mnid;
	const roundingIncrement = GetNumberOption(opts, "roundingIncrement", 1, 5e3, 1);
	invariant$1(VALID_ROUNDING_INCREMENTS.has(roundingIncrement), `Invalid rounding increment value: ${roundingIncrement}.
Valid values are ${Array.from(VALID_ROUNDING_INCREMENTS).join(", ")}.`, RangeError);
	const roundingMode = GetOption(opts, "roundingMode", "string", [
		"ceil",
		"floor",
		"expand",
		"trunc",
		"halfCeil",
		"halfFloor",
		"halfExpand",
		"halfTrunc",
		"halfEven"
	], "halfExpand");
	const roundingPriority = GetOption(opts, "roundingPriority", "string", [
		"auto",
		"morePrecision",
		"lessPrecision"
	], "auto");
	const trailingZeroDisplay = GetOption(opts, "trailingZeroDisplay", "string", ["auto", "stripIfInteger"], "auto");
	if (roundingIncrement !== 1) mxfdDefault = mnfdDefault;
	internalSlots.roundingIncrement = roundingIncrement;
	internalSlots.roundingMode = roundingMode;
	internalSlots.trailingZeroDisplay = trailingZeroDisplay;
	const hasSd = mnsd !== void 0 || mxsd !== void 0;
	const hasFd = mnfd !== void 0 || mxfd !== void 0;
	let needSd = true;
	let needFd = true;
	if (roundingPriority === "auto") {
		needSd = hasSd;
		if (hasSd || !hasFd && notation === "compact") needFd = false;
	}
	if (needSd) {
		if (hasSd) {
			internalSlots.minimumSignificantDigits = DefaultNumberOption(mnsd, 1, 21, 1);
			internalSlots.maximumSignificantDigits = DefaultNumberOption(mxsd, internalSlots.minimumSignificantDigits, 21, 21);
		} else {
			internalSlots.minimumSignificantDigits = 1;
			internalSlots.maximumSignificantDigits = 21;
		}
	}
	if (needFd) {
		if (hasFd) {
			mnfd = DefaultNumberOption(mnfd, 0, 100, void 0);
			mxfd = DefaultNumberOption(mxfd, 0, 100, void 0);
			if (mnfd === void 0) {
				invariant$1(mxfd !== void 0, "maximumFractionDigits must be defined");
				mnfd = Math.min(mnfdDefault, mxfd);
			} else if (mxfd === void 0) mxfd = Math.max(mxfdDefault, mnfd);
			else if (mnfd > mxfd) throw new RangeError(`Invalid range, ${mnfd} > ${mxfd}`);
			internalSlots.minimumFractionDigits = mnfd;
			internalSlots.maximumFractionDigits = mxfd;
		} else {
			internalSlots.minimumFractionDigits = mnfdDefault;
			internalSlots.maximumFractionDigits = mxfdDefault;
		}
	}
	if (!needSd && !needFd) {
		internalSlots.minimumFractionDigits = 0;
		internalSlots.maximumFractionDigits = 0;
		internalSlots.minimumSignificantDigits = 1;
		internalSlots.maximumSignificantDigits = 2;
		internalSlots.roundingType = "morePrecision";
		internalSlots.roundingPriority = "morePrecision";
	} else if (roundingPriority === "morePrecision") {
		internalSlots.roundingType = "morePrecision";
		internalSlots.roundingPriority = "morePrecision";
	} else if (roundingPriority === "lessPrecision") {
		internalSlots.roundingType = "lessPrecision";
		internalSlots.roundingPriority = "lessPrecision";
	} else if (hasSd) {
		internalSlots.roundingType = "significantDigits";
		internalSlots.roundingPriority = "auto";
	} else {
		internalSlots.roundingType = "fractionDigits";
		internalSlots.roundingPriority = "auto";
	}
	if (roundingIncrement !== 1) {
		invariant$1(internalSlots.roundingType === "fractionDigits", "Invalid roundingType", TypeError);
		invariant$1(internalSlots.maximumFractionDigits === internalSlots.minimumFractionDigits, "With roundingIncrement > 1, maximumFractionDigits and minimumFractionDigits must be equal.", RangeError);
	}
}
// packages/ecma402-abstract/IsWellFormedCurrencyCode.js
/**
* This follows https://tc39.es/ecma402/#sec-case-sensitivity-and-case-mapping
* @param str string to convert
*/
function toUpperCase(str) {
	return str.replace(/([a-z])/g, (_, c) => c.toUpperCase());
}
const NOT_A_Z_REGEX = /[^A-Z]/;
/**
* https://tc39.es/ecma402/#sec-iswellformedcurrencycode
*/
function IsWellFormedCurrencyCode(currency) {
	currency = toUpperCase(currency);
	if (currency.length !== 3) return false;
	if (NOT_A_Z_REGEX.test(currency)) return false;
	return true;
}
// packages/ecma402-abstract/IsSanctionedSimpleUnitIdentifier.js
/**
* https://tc39.es/ecma402/#table-sanctioned-simple-unit-identifiers
*/
const SANCTIONED_UNITS = [
	"angle-degree",
	"area-acre",
	"area-hectare",
	"concentr-percent",
	"digital-bit",
	"digital-byte",
	"digital-gigabit",
	"digital-gigabyte",
	"digital-kilobit",
	"digital-kilobyte",
	"digital-megabit",
	"digital-megabyte",
	"digital-petabyte",
	"digital-terabit",
	"digital-terabyte",
	"duration-day",
	"duration-hour",
	"duration-microsecond",
	"duration-millisecond",
	"duration-minute",
	"duration-month",
	"duration-nanosecond",
	"duration-second",
	"duration-week",
	"duration-year",
	"length-centimeter",
	"length-foot",
	"length-inch",
	"length-kilometer",
	"length-meter",
	"length-mile-scandinavian",
	"length-mile",
	"length-millimeter",
	"length-yard",
	"mass-gram",
	"mass-kilogram",
	"mass-ounce",
	"mass-pound",
	"mass-stone",
	"temperature-celsius",
	"temperature-fahrenheit",
	"volume-fluid-ounce",
	"volume-gallon",
	"volume-liter",
	"volume-milliliter"
];
function removeUnitNamespace(unit) {
	return unit.slice(unit.indexOf("-") + 1);
}
/**
* https://tc39.es/ecma402/#table-sanctioned-simple-unit-identifiers
*/
const SIMPLE_UNITS = SANCTIONED_UNITS.map(removeUnitNamespace);
/**
* https://tc39.es/ecma402/#sec-issanctionedsimpleunitidentifier
*/
function IsSanctionedSimpleUnitIdentifier(unitIdentifier) {
	return SIMPLE_UNITS.indexOf(unitIdentifier) > -1;
}
// packages/ecma402-abstract/IsWellFormedUnitIdentifier.js
/**
* https://tc39.es/ecma402/#sec-iswellformedunitidentifier
* @param unit
*/
function IsWellFormedUnitIdentifier(unit) {
	if (IsSanctionedSimpleUnitIdentifier(unit)) return true;
	const units = unit.split("-per-");
	if (units.length !== 2) return false;
	const [numerator, denominator] = units;
	if (!IsSanctionedSimpleUnitIdentifier(numerator) || !IsSanctionedSimpleUnitIdentifier(denominator)) return false;
	return true;
}
// packages/ecma402-abstract/NumberFormat/SetNumberFormatUnitOptions.js
/**
* https://tc39.es/ecma402/#sec-setnumberformatunitoptions
*/
function SetNumberFormatUnitOptions(internalSlots, options = Object.create(null)) {
	const style = GetOption(options, "style", "string", [
		"decimal",
		"percent",
		"currency",
		"unit"
	], "decimal");
	internalSlots.style = style;
	const currency = GetOption(options, "currency", "string", void 0, void 0);
	invariant$1(currency === void 0 || IsWellFormedCurrencyCode(currency), "Malformed currency code", RangeError);
	invariant$1(style !== "currency" || currency !== void 0, "currency cannot be undefined", TypeError);
	const currencyDisplay = GetOption(options, "currencyDisplay", "string", [
		"code",
		"symbol",
		"narrowSymbol",
		"name"
	], "symbol");
	const currencySign = GetOption(options, "currencySign", "string", ["standard", "accounting"], "standard");
	const unit = GetOption(options, "unit", "string", void 0, void 0);
	invariant$1(unit === void 0 || IsWellFormedUnitIdentifier(unit), "Invalid unit argument for Intl.NumberFormat()", RangeError);
	invariant$1(style !== "unit" || unit !== void 0, "unit cannot be undefined", TypeError);
	const unitDisplay = GetOption(options, "unitDisplay", "string", [
		"short",
		"narrow",
		"long"
	], "short");
	if (style === "currency") {
		internalSlots.currency = currency.toUpperCase();
		internalSlots.currencyDisplay = currencyDisplay;
		internalSlots.currencySign = currencySign;
	}
	if (style === "unit") {
		internalSlots.unit = unit;
		internalSlots.unitDisplay = unitDisplay;
	}
}
// packages/ecma402-abstract/NumberFormat/InitializeNumberFormat.js
/**
* https://tc39.es/ecma402/#sec-initializenumberformat
*/
function InitializeNumberFormat(nf, locales, opts, { getInternalSlots, localeData, availableLocales, getDefaultLocale, currencyDigitsData }) {
	const requestedLocales = CanonicalizeLocaleList(locales);
	const options = CoerceOptionsToObject(opts);
	const opt = Object.create(null);
	opt.localeMatcher = GetOption(options, "localeMatcher", "string", ["lookup", "best fit"], "best fit");
	const numberingSystem = GetOption(options, "numberingSystem", "string", void 0, void 0);
	if (numberingSystem !== void 0 && !IsUnicodeLocaleIdentifierType(numberingSystem)) throw RangeError(`Invalid numberingSystems: ${numberingSystem}`);
	opt.nu = numberingSystem;
	const r = ResolveLocale(availableLocales, requestedLocales, opt, ["nu"], localeData, getDefaultLocale);
	const dataLocaleData = localeData[r.dataLocale];
	invariant$1(!!dataLocaleData, `Missing locale data for ${r.dataLocale}`);
	const internalSlots = getInternalSlots(nf);
	internalSlots.locale = r.locale;
	internalSlots.dataLocale = r.dataLocale;
	internalSlots.numberingSystem = r.nu;
	internalSlots.dataLocaleData = dataLocaleData;
	SetNumberFormatUnitOptions(internalSlots, options);
	const style = internalSlots.style;
	const notation = GetOption(options, "notation", "string", [
		"standard",
		"scientific",
		"engineering",
		"compact"
	], "standard");
	internalSlots.notation = notation;
	let mnfdDefault;
	let mxfdDefault;
	if (style === "currency" && notation === "standard") {
		const currency = internalSlots.currency;
		const cDigits = CurrencyDigits(currency, { currencyDigitsData });
		mnfdDefault = cDigits;
		mxfdDefault = cDigits;
	} else {
		mnfdDefault = 0;
		mxfdDefault = style === "percent" ? 0 : 3;
	}
	SetNumberFormatDigitOptions(internalSlots, options, mnfdDefault, mxfdDefault, notation);
	const compactDisplay = GetOption(options, "compactDisplay", "string", ["short", "long"], "short");
	let defaultUseGrouping = "auto";
	if (notation === "compact") {
		internalSlots.compactDisplay = compactDisplay;
		defaultUseGrouping = "min2";
	}
	internalSlots.useGrouping = GetStringOrBooleanOption(options, "useGrouping", [
		"min2",
		"auto",
		"always"
	], "always", false, defaultUseGrouping);
	internalSlots.signDisplay = GetOption(options, "signDisplay", "string", [
		"auto",
		"never",
		"always",
		"exceptZero",
		"negative"
	], "auto");
	return nf;
}
// packages/ecma402-abstract/SupportedLocales.js
/**
* https://tc39.es/ecma402/#sec-supportedlocales
* @param availableLocales
* @param requestedLocales
* @param options
*/
function SupportedLocales(availableLocales, requestedLocales, options) {
	let matcher = "best fit";
	if (options !== void 0) {
		options = ToObject(options);
		matcher = GetOption(options, "localeMatcher", "string", ["lookup", "best fit"], "best fit");
	}
	if (matcher === "best fit") return LookupSupportedLocales(Array.from(availableLocales), requestedLocales);
	return LookupSupportedLocales(Array.from(availableLocales), requestedLocales);
}
// packages/ecma262-abstract/ToPrimitive.js
function invariant(condition, message, Err = Error) {
	if (!condition) throw new Err(message);
}
function IsCallable(fn) {
	return typeof fn === "function";
}
function OrdinaryToPrimitive(O, hint) {
	let methodNames;
	if (hint === "string") methodNames = ["toString", "valueOf"];
	else methodNames = ["valueOf", "toString"];
	for (const name of methodNames) {
		const method = O[name];
		if (IsCallable(method)) {
			let result = method.call(O);
			if (typeof result !== "object") return result;
		}
	}
	throw new TypeError("Cannot convert object to primitive value");
}
/**
* https://tc39.es/ecma262/#sec-toprimitive
*/
function ToPrimitive(input, preferredType) {
	if (typeof input === "object" && input != null) {
		const exoticToPrim = Symbol.toPrimitive in input ? input[Symbol.toPrimitive] : void 0;
		let hint;
		if (exoticToPrim !== void 0) {
			if (preferredType === void 0) hint = "default";
			else if (preferredType === "string") hint = "string";
			else {
				invariant(preferredType === "number", "preferredType must be \"string\" or \"number\"");
				hint = "number";
			}
			let result = exoticToPrim.call(input, hint);
			if (typeof result !== "object") return result;
			throw new TypeError("Cannot convert exotic object to primitive.");
		}
		if (preferredType === void 0) preferredType = "number";
		return OrdinaryToPrimitive(input, preferredType);
	}
	return input;
}
// packages/ecma402-abstract/ToIntlMathematicalValue.js
/**
* https://tc39.es/ecma402/#sec-tointlmathematicalvalue
* Converts input to a mathematical value, supporting BigInt
*/
function ToIntlMathematicalValue(input) {
	if (typeof input === "bigint") return new Decimal(input.toString());
	let primValue = ToPrimitive(input, "number");
	if (typeof primValue === "symbol") throw new TypeError("Cannot convert a Symbol value to a number");
	if (typeof primValue === "string") {
		const rounded = +primValue;
		if (rounded !== rounded || rounded === Infinity || rounded === -Infinity || rounded === 0) return new Decimal(rounded);
		const text = primValue.trim();
		if (/^0[xob]/i.test(text)) return new Decimal(BigInt(text));
		primValue = text;
	}
	if (primValue === void 0) return new Decimal(NaN);
	if (primValue === true) return new Decimal(1);
	if (primValue === false) return new Decimal(0);
	if (primValue === null) return new Decimal(0);
	try {
		return new Decimal(primValue);
	} catch {
		return new Decimal(NaN);
	}
}
// node_modules/.aspect_rules_js/@formatjs_generated+cldr.number@0.0.0/node_modules/@formatjs_generated/cldr.number/currency-digits.js
const currencyDigitsData = {
	"ADP": 0,
	"AFN": 0,
	"ALL": 0,
	"AMD": 2,
	"BHD": 3,
	"BIF": 0,
	"BYN": 2,
	"BYR": 0,
	"CAD": 2,
	"CHF": 2,
	"CLF": 4,
	"CLP": 0,
	"COP": 0,
	"CRC": 2,
	"CZK": 2,
	"DEFAULT": 2,
	"DJF": 0,
	"DKK": 2,
	"ESP": 0,
	"GNF": 0,
	"GYD": 2,
	"HUF": 0,
	"IDR": 0,
	"IQD": 0,
	"IRR": 0,
	"ISK": 0,
	"ITL": 0,
	"JOD": 3,
	"JPY": 0,
	"KMF": 0,
	"KPW": 0,
	"KRW": 0,
	"KWD": 3,
	"LAK": 0,
	"LBP": 0,
	"LUF": 0,
	"LYD": 3,
	"MGA": 0,
	"MGF": 0,
	"MMK": 0,
	"MNT": 2,
	"MRO": 0,
	"MRU": 2,
	"MUR": 2,
	"NOK": 2,
	"OMR": 3,
	"PKR": 2,
	"PYG": 0,
	"RSD": 2,
	"RWF": 0,
	"SEK": 2,
	"SLE": 2,
	"SLL": 0,
	"SOS": 0,
	"STD": 0,
	"SYP": 0,
	"TMM": 0,
	"TND": 3,
	"TRL": 0,
	"TWD": 2,
	"TZS": 2,
	"UGX": 0,
	"UYI": 0,
	"UYW": 4,
	"UZS": 2,
	"VEF": 2,
	"VND": 0,
	"VUV": 0,
	"XAD": 2,
	"XAF": 0,
	"XAU": 2,
	"XOF": 0,
	"XPF": 0,
	"YER": 0,
	"ZMK": 0,
	"ZWD": 0
};
// packages/intl-numberformat/get_internal_slots.ts
const internalSlotMap = /* @__PURE__ */ new WeakMap();
function getInternalSlots(x, initialize = false) {
	let internalSlots = internalSlotMap.get(x);
	if (!internalSlots && initialize) {
		internalSlots = Object.create(null);
		internalSlotMap.set(x, internalSlots);
	}
	if (!internalSlots) throw new TypeError("Receiver is not an initialized Intl.NumberFormat");
	return internalSlots;
}
// packages/intl-numberformat/core.ts
const RESOLVED_OPTIONS_KEYS = [
	"locale",
	"numberingSystem",
	"style",
	"currency",
	"currencyDisplay",
	"currencySign",
	"unit",
	"unitDisplay",
	"minimumIntegerDigits",
	"minimumFractionDigits",
	"maximumFractionDigits",
	"minimumSignificantDigits",
	"maximumSignificantDigits",
	"useGrouping",
	"notation",
	"compactDisplay",
	"signDisplay",
	"roundingIncrement",
	"roundingMode"
];
/**
* https://tc39.es/ecma402/#sec-intl-numberformat-constructor
*/
const NumberFormat = function(locales, options) {
	if (!this || !OrdinaryHasInstance(NumberFormat, this)) return new NumberFormat(locales, options);
	InitializeNumberFormat(this, locales, options, {
		getInternalSlots: (nf) => getInternalSlots(nf, true),
		localeData: NumberFormat.localeData,
		availableLocales: NumberFormat.availableLocales,
		getDefaultLocale: NumberFormat.getDefaultLocale,
		currencyDigitsData
	});
	const internalSlots = getInternalSlots(this);
	const dataLocale = internalSlots.dataLocale;
	const dataLocaleData = NumberFormat.localeData[dataLocale];
	invariant$1(dataLocaleData !== void 0, `Cannot load locale-dependent data for ${dataLocale}.`);
	internalSlots.pl = createMemoizedPluralRules(dataLocale, Object.assign(Object.create(null), {
		minimumFractionDigits: internalSlots.minimumFractionDigits,
		maximumFractionDigits: internalSlots.maximumFractionDigits,
		minimumIntegerDigits: internalSlots.minimumIntegerDigits,
		minimumSignificantDigits: internalSlots.minimumSignificantDigits,
		maximumSignificantDigits: internalSlots.maximumSignificantDigits
	}));
	return this;
};
const { formatToParts, formatRange, formatRangeToParts } = {
	formatToParts(x) {
		getInternalSlots(this);
		return FormatNumericToParts(this, ToIntlMathematicalValue(x), { getInternalSlots });
	},
	formatRange(start, end) {
		getInternalSlots(this);
		if (start === void 0 || end === void 0) throw new TypeError("Range endpoints must not be undefined");
		return FormatNumericRange(this, ToIntlMathematicalValue(start), ToIntlMathematicalValue(end), { getInternalSlots });
	},
	formatRangeToParts(start, end) {
		getInternalSlots(this);
		if (start === void 0 || end === void 0) throw new TypeError("Range endpoints must not be undefined");
		return FormatNumericRangeToParts(this, ToIntlMathematicalValue(start), ToIntlMathematicalValue(end), { getInternalSlots });
	}
};
defineProperty(NumberFormat.prototype, "formatToParts", { value: formatToParts });
defineProperty(NumberFormat.prototype, "formatRange", { value: formatRange });
defineProperty(NumberFormat.prototype, "formatRangeToParts", { value: formatRangeToParts });
const { resolvedOptions } = { resolvedOptions() {
	const internalSlots = getInternalSlots(this);
	const ro = {};
	for (const key of RESOLVED_OPTIONS_KEYS) {
		const value = internalSlots[key];
		if (value !== void 0) ro[key] = value;
	}
	if (internalSlots.roundingType === "morePrecision") ro.roundingPriority = "morePrecision";
	else if (internalSlots.roundingType === "lessPrecision") ro.roundingPriority = "lessPrecision";
	else ro.roundingPriority = "auto";
	ro.trailingZeroDisplay = internalSlots.trailingZeroDisplay;
	return ro;
} };
defineProperty(NumberFormat.prototype, "resolvedOptions", { value: resolvedOptions });
const formatDescriptor = {
	enumerable: false,
	configurable: true,
	get() {
		const internalSlots = getInternalSlots(this);
		let boundFormat = internalSlots.boundFormat;
		if (boundFormat === void 0) {
			boundFormat = (value) => FormatNumeric(internalSlots, ToIntlMathematicalValue(value));
			try {
				Object.defineProperty(boundFormat, "name", {
					configurable: true,
					enumerable: false,
					writable: false,
					value: ""
				});
			} catch {}
			internalSlots.boundFormat = boundFormat;
		}
		return boundFormat;
	}
};
try {
	Object.defineProperty(formatDescriptor.get, "name", {
		configurable: true,
		enumerable: false,
		writable: false,
		value: "get format"
	});
} catch {}
Object.defineProperty(NumberFormat.prototype, "format", formatDescriptor);
const { supportedLocalesOf: supportedLocalesOf$1 } = { supportedLocalesOf(locales, options) {
	return SupportedLocales(NumberFormat.availableLocales, CanonicalizeLocaleList(locales), options);
} };
defineProperty(NumberFormat, "supportedLocalesOf", { value: supportedLocalesOf$1 });
NumberFormat.__addLocaleData = function __addLocaleData(...data) {
	for (const { data: source, locale } of data) {
		const d = source.numbers.aliases ? {
			...source,
			numbers: {
				...source.numbers,
				symbols: { ...source.numbers.symbols },
				decimal: { ...source.numbers.decimal },
				percent: { ...source.numbers.percent },
				currency: { ...source.numbers.currency }
			}
		} : source;
		for (const system of Object.keys(source.numbers.aliases || {})) {
			const target = source.numbers.aliases[system];
			d.numbers.symbols[system] = d.numbers.symbols[target];
			d.numbers.decimal[system] = d.numbers.decimal[target];
			d.numbers.percent[system] = d.numbers.percent[target];
			d.numbers.currency[system] = d.numbers.currency[target];
		}
		const compactTables = /* @__PURE__ */ new Set();
		for (const system of Object.keys(source.numbers.decimal)) {
			compactTables.add(source.numbers.decimal[system].short);
			compactTables.add(source.numbers.decimal[system].long);
		}
		for (const system of Object.keys(source.numbers.currency)) {
			const short = source.numbers.currency[system].short;
			if (short) compactTables.add(short);
		}
		for (const table of compactTables) invalidateCompactPatterns(table);
		registerLocaleData(locale, d, NumberFormat.localeData, NumberFormat.availableLocales);
		if (!NumberFormat.__defaultLocale) NumberFormat.__defaultLocale = locale;
	}
};
NumberFormat.__addUnitData = function __addUnitData(locale, unitsData) {
	const { [locale]: existingData } = NumberFormat.localeData;
	if (!existingData) throw new Error(`Locale data for "${locale}" has not been loaded in NumberFormat. 
Please __addLocaleData before adding additional unit data`);
	for (const unit in unitsData.simple) existingData.units.simple[unit] = unitsData.simple[unit];
	for (const unit in unitsData.compound) existingData.units.compound[unit] = unitsData.compound[unit];
};
NumberFormat.__defaultLocale = "";
NumberFormat.localeData = {};
NumberFormat.availableLocales = /* @__PURE__ */ new Set();
NumberFormat.getDefaultLocale = () => {
	return NumberFormat.__defaultLocale;
};
NumberFormat.polyfilled = true;
try {
	if (typeof Symbol !== "undefined") Object.defineProperty(NumberFormat.prototype, Symbol.toStringTag, {
		configurable: true,
		enumerable: false,
		writable: false,
		value: "Intl.NumberFormat"
	});
	Object.defineProperty(NumberFormat.prototype.constructor, "length", {
		configurable: true,
		enumerable: false,
		writable: false,
		value: 0
	});
	Object.defineProperty(NumberFormat.supportedLocalesOf, "length", {
		configurable: true,
		enumerable: false,
		writable: false,
		value: 1
	});
	Object.defineProperty(NumberFormat, "prototype", {
		configurable: false,
		enumerable: false,
		writable: false,
		value: NumberFormat.prototype
	});
} catch {}
// packages/intl-numberformat/to_locale_string.ts
/**
* Number.prototype.toLocaleString and BigInt.prototype.toLocaleString ponyfill
* https://tc39.es/ecma402/#sup-number.prototype.tolocalestring
*/
function toLocaleString(x, locales, options) {
	return new NumberFormat(locales, options).format(x);
}
// node_modules/.aspect_rules_js/@formatjs_generated+cldr.supported-locales@0.0.0/node_modules/@formatjs_generated/cldr.supported-locales/intl-numberformat.js
const supportedLocales = [
	"ady",
	"ady-JO",
	"ady-TR",
	"af",
	"af-NA",
	"agq",
	"ak",
	"am",
	"ar",
	"ar-AE",
	"ar-BH",
	"ar-DJ",
	"ar-DZ",
	"ar-EG",
	"ar-EH",
	"ar-ER",
	"ar-IL",
	"ar-IQ",
	"ar-JO",
	"ar-KM",
	"ar-KW",
	"ar-LB",
	"ar-LY",
	"ar-MA",
	"ar-MR",
	"ar-OM",
	"ar-PS",
	"ar-QA",
	"ar-SA",
	"ar-SD",
	"ar-SO",
	"ar-SS",
	"ar-SY",
	"ar-TD",
	"ar-TN",
	"ar-YE",
	"as",
	"asa",
	"ast",
	"az",
	"az-Cyrl",
	"az-Latn",
	"ba",
	"bal-Latn",
	"bas",
	"be",
	"be-tarask",
	"bem",
	"bez",
	"bg",
	"bgc",
	"bho",
	"blo",
	"bm",
	"bn",
	"bn-IN",
	"bo",
	"bo-IN",
	"br",
	"brx",
	"bs",
	"bs-Cyrl",
	"bs-Latn",
	"bua",
	"ca",
	"ca-AD",
	"ca-ES-valencia",
	"ca-FR",
	"ca-IT",
	"ccp",
	"ccp-IN",
	"ce",
	"ceb",
	"cgg",
	"chr",
	"ckb",
	"ckb-IR",
	"cop",
	"cs",
	"csw",
	"cv",
	"cy",
	"da",
	"da-GL",
	"dav",
	"de",
	"de-AT",
	"de-BE",
	"de-CH",
	"de-IT",
	"de-LI",
	"de-LU",
	"dje",
	"doi",
	"dsb",
	"dua",
	"dyo",
	"dz",
	"ebu",
	"ee",
	"ee-TG",
	"el",
	"el-CY",
	"el-polyton",
	"en",
	"en-001",
	"en-150",
	"en-AE",
	"en-AG",
	"en-AI",
	"en-AS",
	"en-AT",
	"en-AU",
	"en-BB",
	"en-BE",
	"en-BI",
	"en-BM",
	"en-BS",
	"en-BW",
	"en-BZ",
	"en-CA",
	"en-CC",
	"en-CH",
	"en-CK",
	"en-CM",
	"en-CX",
	"en-CY",
	"en-CZ",
	"en-DE",
	"en-DG",
	"en-DK",
	"en-DM",
	"en-EE",
	"en-ER",
	"en-ES",
	"en-FI",
	"en-FJ",
	"en-FK",
	"en-FM",
	"en-FR",
	"en-GB",
	"en-GD",
	"en-GE",
	"en-GG",
	"en-GH",
	"en-GI",
	"en-GM",
	"en-GS",
	"en-GU",
	"en-GY",
	"en-HK",
	"en-HU",
	"en-ID",
	"en-IE",
	"en-IL",
	"en-IM",
	"en-IN",
	"en-IO",
	"en-IT",
	"en-JE",
	"en-JM",
	"en-JP",
	"en-KE",
	"en-KI",
	"en-KN",
	"en-KY",
	"en-LC",
	"en-LR",
	"en-LS",
	"en-LT",
	"en-LV",
	"en-MG",
	"en-MH",
	"en-MO",
	"en-MP",
	"en-MS",
	"en-MT",
	"en-MU",
	"en-MV",
	"en-MW",
	"en-MY",
	"en-NA",
	"en-NF",
	"en-NG",
	"en-NL",
	"en-NO",
	"en-NR",
	"en-NU",
	"en-NZ",
	"en-PG",
	"en-PH",
	"en-PK",
	"en-PL",
	"en-PN",
	"en-PR",
	"en-PT",
	"en-PW",
	"en-RO",
	"en-RW",
	"en-SB",
	"en-SC",
	"en-SD",
	"en-SE",
	"en-SG",
	"en-SH",
	"en-SI",
	"en-SK",
	"en-SL",
	"en-SS",
	"en-SX",
	"en-SZ",
	"en-TC",
	"en-TK",
	"en-TO",
	"en-TT",
	"en-TV",
	"en-TZ",
	"en-UA",
	"en-UG",
	"en-UM",
	"en-VC",
	"en-VG",
	"en-VI",
	"en-VU",
	"en-WS",
	"en-ZA",
	"en-ZM",
	"en-ZW",
	"eo",
	"es",
	"es-419",
	"es-AR",
	"es-BO",
	"es-BR",
	"es-BZ",
	"es-CL",
	"es-CO",
	"es-CR",
	"es-CU",
	"es-DO",
	"es-EA",
	"es-EC",
	"es-GQ",
	"es-GT",
	"es-HN",
	"es-IC",
	"es-MX",
	"es-NI",
	"es-PA",
	"es-PE",
	"es-PH",
	"es-PR",
	"es-PY",
	"es-SV",
	"es-US",
	"es-UY",
	"es-VE",
	"et",
	"eu",
	"ewo",
	"fa",
	"fa-AF",
	"ff",
	"ff-Adlm",
	"ff-Adlm-BF",
	"ff-Adlm-CM",
	"ff-Adlm-GH",
	"ff-Adlm-GM",
	"ff-Adlm-GW",
	"ff-Adlm-LR",
	"ff-Adlm-MR",
	"ff-Adlm-NE",
	"ff-Adlm-NG",
	"ff-Adlm-SL",
	"ff-Adlm-SN",
	"ff-Latn",
	"ff-Latn-BF",
	"ff-Latn-CM",
	"ff-Latn-GH",
	"ff-Latn-GM",
	"ff-Latn-GN",
	"ff-Latn-GW",
	"ff-Latn-LR",
	"ff-Latn-MR",
	"ff-Latn-NE",
	"ff-Latn-NG",
	"ff-Latn-SL",
	"fi",
	"fil",
	"fo",
	"fo-DK",
	"fr",
	"fr-BE",
	"fr-BF",
	"fr-BI",
	"fr-BJ",
	"fr-BL",
	"fr-CA",
	"fr-CD",
	"fr-CF",
	"fr-CG",
	"fr-CH",
	"fr-CI",
	"fr-CM",
	"fr-DJ",
	"fr-DZ",
	"fr-GA",
	"fr-GF",
	"fr-GN",
	"fr-GP",
	"fr-GQ",
	"fr-HT",
	"fr-KM",
	"fr-LU",
	"fr-MA",
	"fr-MC",
	"fr-MF",
	"fr-MG",
	"fr-ML",
	"fr-MQ",
	"fr-MR",
	"fr-MU",
	"fr-NC",
	"fr-NE",
	"fr-PF",
	"fr-PM",
	"fr-RE",
	"fr-RW",
	"fr-SC",
	"fr-SN",
	"fr-SY",
	"fr-TD",
	"fr-TG",
	"fr-TN",
	"fr-VU",
	"fr-WF",
	"fr-YT",
	"fur",
	"fy",
	"ga",
	"ga-GB",
	"gaa",
	"gd",
	"gl",
	"gsw",
	"gsw-FR",
	"gsw-LI",
	"gu",
	"guz",
	"gv",
	"ha",
	"ha-GH",
	"ha-NE",
	"haw",
	"he",
	"hi",
	"hi-Latn",
	"hr",
	"hr-BA",
	"hsb",
	"hu",
	"hy",
	"ia",
	"id",
	"ie",
	"ig",
	"ii",
	"is",
	"it",
	"it-CH",
	"it-SM",
	"it-VA",
	"ja",
	"jgo",
	"jmc",
	"jv",
	"ka",
	"kab",
	"kam",
	"kbd",
	"kbd-TR",
	"kde",
	"kea",
	"kek",
	"kgp",
	"khq",
	"ki",
	"kk",
	"kk-Arab",
	"kk-Cyrl",
	"kk-KZ",
	"kkj",
	"kl",
	"kln",
	"km",
	"kn",
	"ko",
	"ko-CN",
	"ko-KP",
	"kok",
	"kok-Deva",
	"kok-Latn",
	"ks",
	"ks-Arab",
	"ks-Deva",
	"ksb",
	"ksf",
	"ksh",
	"ku",
	"ku-Latn",
	"ku-Latn-IQ",
	"ku-Latn-SY",
	"ku-TR",
	"kw",
	"kxv",
	"kxv-Deva",
	"kxv-Latn",
	"kxv-Orya",
	"kxv-Telu",
	"ky",
	"lag",
	"lb",
	"lg",
	"lij",
	"lkt",
	"lld",
	"lmo",
	"ln",
	"ln-AO",
	"ln-CF",
	"ln-CG",
	"lo",
	"lrc",
	"lrc-IQ",
	"lt",
	"lu",
	"luo",
	"luy",
	"lv",
	"mai",
	"mas",
	"mas-TZ",
	"mer",
	"mfe",
	"mg",
	"mgh",
	"mgo",
	"mi",
	"mk",
	"ml",
	"mn",
	"mni",
	"mni-Beng",
	"mr",
	"ms",
	"ms-BN",
	"ms-ID",
	"ms-SG",
	"mt",
	"mua",
	"my",
	"mzn",
	"naq",
	"nb",
	"nb-SJ",
	"nd",
	"nds",
	"nds-NL",
	"ne",
	"ne-IN",
	"nl",
	"nl-AW",
	"nl-BE",
	"nl-BQ",
	"nl-CW",
	"nl-SR",
	"nl-SX",
	"nmg",
	"nn",
	"nnh",
	"no",
	"nqo",
	"nso",
	"nus",
	"nyn",
	"oc",
	"oc-ES",
	"om",
	"om-KE",
	"or",
	"os",
	"os-RU",
	"pa",
	"pa-Arab",
	"pa-Guru",
	"pcm",
	"pl",
	"pms",
	"prg",
	"ps",
	"ps-PK",
	"pt",
	"pt-AO",
	"pt-CH",
	"pt-CV",
	"pt-GQ",
	"pt-GW",
	"pt-LU",
	"pt-MO",
	"pt-MZ",
	"pt-PT",
	"pt-ST",
	"pt-TL",
	"qu",
	"qu-BO",
	"qu-EC",
	"quc",
	"raj",
	"rm",
	"rn",
	"ro",
	"ro-MD",
	"rof",
	"ru",
	"ru-BY",
	"ru-KG",
	"ru-KZ",
	"ru-MD",
	"ru-UA",
	"rw",
	"rwk",
	"sa",
	"sah",
	"saq",
	"sat",
	"sat-Olck",
	"sbp",
	"sc",
	"scn",
	"sd",
	"sd-Arab",
	"sd-Deva",
	"se",
	"se-FI",
	"se-SE",
	"seh",
	"ses",
	"sg",
	"shi",
	"shi-Latn",
	"shi-Tfng",
	"shn",
	"shn-TH",
	"si",
	"sk",
	"sl",
	"smn",
	"sn",
	"so",
	"so-DJ",
	"so-ET",
	"so-KE",
	"sq",
	"sq-MK",
	"sq-XK",
	"sr",
	"sr-Cyrl",
	"sr-Cyrl-BA",
	"sr-Cyrl-ME",
	"sr-Cyrl-XK",
	"sr-Latn",
	"sr-Latn-BA",
	"sr-Latn-ME",
	"sr-Latn-XK",
	"st",
	"st-LS",
	"su",
	"su-Latn",
	"suz-Sunu",
	"sv",
	"sv-AX",
	"sv-FI",
	"sw",
	"sw-CD",
	"sw-KE",
	"sw-UG",
	"syr",
	"syr-SY",
	"szl",
	"ta",
	"ta-LK",
	"ta-MY",
	"ta-SG",
	"te",
	"teo",
	"teo-KE",
	"tg",
	"th",
	"ti",
	"ti-ER",
	"tk",
	"tn",
	"tn-BW",
	"to",
	"tok",
	"tr",
	"tr-CY",
	"tt",
	"twq",
	"tyv",
	"tzm",
	"ug",
	"uk",
	"und",
	"ur",
	"ur-IN",
	"uz",
	"uz-Arab",
	"uz-Cyrl",
	"uz-Latn",
	"vai",
	"vai-Latn",
	"vai-Vaii",
	"vec",
	"vi",
	"vmw",
	"vun",
	"wae",
	"wo",
	"xh",
	"xnr",
	"xog",
	"yav",
	"yi",
	"yo",
	"yo-BJ",
	"yrl",
	"yrl-CO",
	"yrl-VE",
	"yue",
	"yue-Hans",
	"yue-Hant",
	"yue-Hant-CN",
	"yue-Hant-MO",
	"za",
	"zgh",
	"zh",
	"zh-Hans",
	"zh-Hans-HK",
	"zh-Hans-MO",
	"zh-Hans-MY",
	"zh-Hans-SG",
	"zh-Hant",
	"zh-Hant-HK",
	"zh-Hant-MO",
	"zh-Hant-MY",
	"zu"
];
// packages/intl-numberformat/should-polyfill.ts
/**
* Check if this is old Node that only supports en
* @returns
*/
function onlySupportsEn() {
	return !Intl.NumberFormat.polyfilled && !Intl.NumberFormat.supportedLocalesOf(["es"]).length;
}
/**
* Check if Intl.NumberFormat is ES2020 compatible.
* Caveat: we are not checking `toLocaleString`.
*
* @public
* @param unit unit to check
*/
function supportsES2020() {
	try {
		if (new Intl.NumberFormat("en", {
			style: "unit",
			unit: "bit",
			unitDisplay: "long",
			notation: "scientific"
		}).format(1e4) !== "1E4 bits") return false;
	} catch {
		return false;
	}
	return true;
}
/**
* Check if Intl.NumberFormat is ES2020 compatible.
* Caveat: we are not checking `toLocaleString`.
*
* @public
* @param unit unit to check
*/
function supportsES2023() {
	try {
		return new Intl.NumberFormat("en", {
			notation: "compact",
			minimumSignificantDigits: 3,
			maximumSignificantDigits: 3,
			minimumFractionDigits: 2,
			maximumFractionDigits: 2,
			roundingPriority: "morePrecision"
		}).format(1e8) === "100.00M";
	} catch {
		return false;
	}
}
function supportedLocalesOf(locale) {
	if (!locale) return true;
	const locales = Array.isArray(locale) ? locale : [locale];
	return Intl.NumberFormat.supportedLocalesOf(locales).length === locales.length;
}
function shouldPolyfill(locale = "en") {
	if (typeof Intl === "undefined" || !("NumberFormat" in Intl) || !supportsES2020() || !supportsES2023() || onlySupportsEn() || !supportedLocalesOf(locale)) return locale ? match([locale], supportedLocales, "en") : void 0;
}
// packages/intl-numberformat/polyfill.ts
const intl = ensureIntl();
if (shouldPolyfill()) {
	defineProperty(intl, "NumberFormat", { value: NumberFormat });
	defineProperty(Number.prototype, "toLocaleString", { value: function toLocaleString$1(locales, options) {
		return toLocaleString(this, locales, options);
	} });
	if (typeof BigInt !== "undefined") defineProperty(BigInt.prototype, "toLocaleString", { value: function toLocaleString$2(locales, options) {
		return toLocaleString(this, locales, options);
	} });
	const buf = globalThis.__FORMATJS_NUMBERFORMAT_DATA__;
	if (buf) {
		for (const d of buf) NumberFormat.__addLocaleData(d);
		delete globalThis.__FORMATJS_NUMBERFORMAT_DATA__;
	}
}

