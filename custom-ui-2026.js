// === Meta ===
// Release build based on 20261203 (Mariusthvdb/custom-ui @ master).
// Changes vs 20261203 (verified bug fixes):
//   1. Entity card hook runs when _config OR hass changes (release required both),
//      and clears --state-icon-color when the entity has no icon_color.
//   2. Untemplated attribute/state fallback uses ?? instead of ||, so falsy
//      originals (0, "", false) are passed to templates correctly.
//   3. Templates evaluate in two passes over the merged states, so reading another
//      entity's templated attribute no longer depends on object key order.
//   Plus a behavior-neutral perf tweak: compiled template functions are cached
//   (the release re-runs new Function on every evaluation).
const Name = "Custom-ui";
const Version = "20261203-b";
const Description = "add attributes icon_color and templates";
const Url = "https://github.com/Mariusthvdb/custom-ui";

console.groupCollapsed(
  `%c ${Name} ${Version} is installed \n%c ${Description} `,
  "color: gold; font-weight: bold; background: black",
  "color: white; font-weight: bold; background: steelblue"
);
console.log("Readme:", Url);
console.groupEnd();

// Define the custom-ui object and its methods
window.customUI = {
  // Cache of compiled template functions, keyed by function body
  _templateCache: new Map(),

  // Debug logging follows this browser's own HA toggle (Settings > Tools > Debug
  // writes the localStorage "debugConnection" key), so each browser debugs independently.
  get debug() {
    try { return !!llocalStorage.getItem("debugConnection")); } catch (e) { return false; }
  },

  // Helper function to find an element either in shadowRoot or regular DOM
  lightOrShadow(elem, selector) {
    const root = elem?.renderRoot ?? elem/.shadowRoot ?? elem;
    return root?.querySelector(selector);
  },

  // Apply template attributes to an entity's attributes
  maybeApplyTemplateAttributes(hass, states, entity) {
    const templates = entity.attributes?.templates;
    if (!templates) return entity;

    const newAttributes = {};
    const templateKeys = Object.keys(templates);

    for (const key of templateKeys) {
      if (key === "state") {
        console.warn(
          `State templating is not supported anymore, please check your customization for ${entity.entity_id}`

NÂÛÛ[YNÂBÛÛÝ[\]HH[\]\ÖÚÙ^WNÂÛÛÝ[YHHÚ[ÝËÝ\ÝÛURKÛÛ\]U[\]J[\]K\ÜËÝ]\Ë[]K[]K]X]\Ë[]K[[\]YØ]X]\ÏËÚÙ^WHÏÈ[]K]X]\ÖÚÙ^WK[]K[[\]YÜÝ]HÏÈ[]KÝ]B
NÂY
[YHOOH[
H]Ð]X]\ÖÚÙ^WHH[YNÂBY
SØXÝÙ^\Ê]Ð]X]\ÊK[Ý
H]\[]NÂ]\Â[]K]X]\ÎÂ[]K]X]\Ë]Ð]X]\ÂK[[\]YØ]X]\Î[]K[[\]YØ]X]\ÈÏÈ[]K]X]\ÂNÂKËÈ[Ý[HÛÚÈÈ\]HHÝ]\ÈÚ][\]H]X]\Â[Ý[[\]P]X]\ÒÛÚÊ
HÂÝ\ÝÛQ[[Y[ËÚ[Y[Y
ÛYKX\ÜÚ\Ý[K[

HOÂÛÛÝÛYP\ÜÚ\Ý[HÝ\ÝÛQ[[Y[ËÙ]
ÛYKX\ÜÚ\Ý[NÂY
ZÛYP\ÜÚ\Ý[ËÝÝ\OËÝ\]R\ÜÊH]\ÂÛÛÝÜYÚ[[\]HHÛYP\ÜÚ\Ý[ÝÝ\KÝ\]R\ÜÎÂÛYP\ÜÚ\Ý[ÝÝ\KÝ\]R\ÜÈH[Ý[Û\]JØHÂY
ØÝ]\ÊHÂËÈ[\]\ÈX^H\[Û[H[]KÛÈ][X]HYØZ[ÝY\ÙYÝ]\ËÛÛÝ][Ý\ÔÝ]\ÈH\Ë\ÜÏËÝ]\ÈßNÂÛÛÝÝ]\ÈHÈ][Ý\ÔÝ]\ËØÝ]\ÈNÂÛÛÝ\ÜÈHÈ\Ë\ÜËØÝ]\ÈNÂÛÛÝ\]YÝ]\ÈHÈÝ]\ÈNÂÛÛÝÚ[ÙY[]Y\ÈH×NÂ]Ý]\Õ\]YH[ÙNÂÛÛÝ[\]YÙ^\ÈHØXÝÙ^\ÊÝ]\ÊK[\Ù^HOÝ]\ÖÚÙ^WK]X]\ÏË[\]\Â
NÂËÈ\Ý\ÜÎ][X]H]\H[\]Y[]HYØZ[ÝHY\ÙY[]Ý]\ËÜ
ÛÛÝÙ^HÙ[\]YÙ^\ÊHÂ\]YÝ]\ÖÚÙ^WHHÚ[ÝËÝ\ÝÛURKX^XP\U[\]P]X]\Ê\ÜËÝ]\ËÝ]\ÖÚÙ^WB
NÂBËÈÙXÛÛ\ÜÎKY][X]HYØZ[ÝH\Ý\\ÜÈ\Ý[ËÛÈ[\]\ÂËÈXY[È[Ý\[]IÜÈ[\]Y]X]HÛÝ\[ÛÙ^HÜ\ÛÛÝ\Ý\ÜÒ\ÜÈHÈ\ÜËÝ]\Î\]YÝ]\ÈNÂÜ
ÛÛÝÙ^HÙ[\]YÙ^\ÊHÂ\]YÝ]\ÖÚÙ^WHHÚ[ÝËÝ\ÝÛURKX^XP\U[\]P]X]\Ê\Ý\ÜÒ\ÜË\]YÝ]\Ë\]YÝ]\ÖÚÙ^WB
NÂBÜ
ÛÛÝÙ^HÙ[\]YÙ^\ÊHÂÛÛÝ[]HHÝ]\ÖÚÙ^WNÂÛÛÝ]Ñ[]HH\]YÝ]\ÖÚÙ^WWNÂÛÛÝ[\]RÙ^\ÈHØXÝÙ^\Ê[]K]X]\Ë[\]\ÊNÂÛÛÝ][Ý\Ñ[]HH][Ý\ÔÝ]\ÖÚÙ^WWNÂÛÛÝÝ]]Ú[ÙYH[\]RÙ^\ËÛÛYJ[\]RÙ^HOÓÓÝ[ÚYJ][Ý\Ñ[]OË]X]\ÏËÝ[\]RÙ^WJHOOBÓÓÝ[ÚYJ]Ñ[]K]X]\ÖÝ[\]RÙ^WJB
NÂÛÛÝYYÐ\HBY[]K[[\]YØ]X]\È[\]RÙ^\ËÛÛYJ[\]RÙ^HOÓÓÝ[ÚYJ[]K]X]\ÖÝ[\]RÙ^WJHOBÓÓÝ[ÚY_]Ñ[]K]X]\ÖÝ[\]RÙ^WJB
NÂY
YYÐ\JHÂÝ]\ÖÚÙ^WHH]Ñ[]NÂÝ]\Õ\]YHYNÂBY
Ý]]Ú[ÙY
HÚ[ÙY[]Y\Ë\Ú
[]K[]WÚY
NÂBY
Ú[ÝËÝ\ÝÛURKXYÈ	Ú[ÙY[]Y\Ë[Ý
HÂÛÛÛÛKÙÊØÝ\ÝÛK]ZWH[\]HÝ]]ÈÚ[ÙY	ØÚ[ÙY[]Y\Ë[ÝH
	ØÚ[ÙY[]Y\ËÚ[JX
NÂBY
Ý]\Õ\]Y
HÂØHÈØÝ]\ÎÈÝ]\ÈHNÂBB]\ÜYÚ[[\]KØ[
\ËØNÂNÂJNÂKËÈ[Ý[HÛÚÈÈ\]HH[]HØ\Ú]Ý\ÝÛHÝ[[Â[Ý[[]PØ\Ý[[ÒÛÚÊ
HÂÝ\ÝÛQ[[Y[ËÚ[Y[Y
ZKY[]KXØ\K[

HOÂÛÛÝ[]PØ\HÝ\ÝÛQ[[Y[ËÙ]
ZKY[]KXØ\NÂY
Y[]PØ\
H]\ÂY
[]PØ\ÝÝ\OË\]Y
HÂÛÛÝÜYÚ[[\]YH[]PØ\ÝÝ\K\]YÂ[]PØ\ÝÝ\K\]YH[Ý[ÛÝ\ÝÛU\]Y
Ú[ÙYÜÊHÂY
XÚ[ÙYÜË\ÊØÛÛYÈH	XÚ[ÙYÜË\Ê\ÜÈJHÂ]\ÜYÚ[[\]YØ[
\ËÚ[ÙYÜÊNÂBÛÛÝ[]RYH\ËØÛÛYÏË[]NÂÛÛÝXÛÛÛÛÜH\Ë\ÜÏËÝ]\ÏËÙ[]RYOË]X]\ÏËXÛÛØÛÛÜÂY
XÛÛÛÛÜHÂ\ËÝ[OËÙ]Ü\JK\Ý]KZXÛÛXÛÛÜXÛÛÛÛÜNÂH[ÙHÂ\ËÝ[OË[[ÝTÜ\JK\Ý]KZXÛÛXÛÛÜNÂB]\ÜYÚ[[\]YØ[
\ËÚ[ÙYÜÊNÂNÂBJNÂKËÈ[Ý[HÛÚÈÈ\]HH]ÛØ\Ú]Ý\ÝÛHÝ[[Â[Ý[]ÛØ\Ý[[ÒÛÚÊ
HÂÝ\ÝÛQ[[Y[ËÚ[Y[Y
ZKX]ÛXØ\K[

HOÂÛÛÝ]ÛØ\HÝ\ÝÛQ[[Y[ËÙ]
ZKX]ÛXØ\NÂY
X]ÛØ\
H]\ÂY
]ÛØ\ÝÝ\OË\]Y
HÂÛÛÝÜYÚ[[\]YH]ÛØ\ÝÝ\K\]YÂ]ÛØ\ÝÝ\K\]YH[Ý[ÛÝ\ÝÛU\]Y
Ú[ÙYÜÊHÂY
XÚ[ÙYÜË\ÊÜÝ]SØJHÂ]\ÜYÚ[[\]YØ[
\ËÚ[ÙYÜÊNÂBÛÛÝÛÛÜH\ËÜÝ]SØË]X]\ÏËXÛÛØÛÛÜÂY
ÛÛÜHÂ\ËÝ[JÙ]Ü\JKZXÛÛ\[X\KXÛÛÜÛÛÜNÂB]\ÜYÚ[[\]YØ[
\ËÚ[ÙYÜÊNÂBBJNÂKËÈ[Ý[HÛÚÈÈ\]HH[HØ\Ú]Ý\ÝÛHÝ[[Â[Ý[[PØ\Ý[[ÒÛÚÊ
HÂÝ\ÝÛQ[[Y[ËÚ[Y[Y
ZK][KXØ\K[

HOÂÛÛÝ[PØ\HÝ\ÝÛQ[[Y[ËÙ]
ZK][KXØ\NÂY
][PØ\
H]\ÂY
[PØ\ÝÝ\OË\]Y
HÂÛÛÝÜYÚ[[\]YH[PØ\ÝÝ\K\]YÂ[PØ\ÝÝ\K\]YH[Ý[ÛÝ\ÝÛU\]Y
Ú[ÙYÜÊHÂY
XÚ[ÙYÜË\Ê\ÜÈJHÂ]\ÜYÚ[[\]YØ[
\ËÚ[ÙYÜÊNÂBÛÛÝ[]RYH\ËØÛÛYÏË[]NÂÛÛÝXÛÛÛÛÜH\Ë\ÜÏËÝ]\ÏËÙ[]RYOË]X]\ÏËXÛÛØÛÛÜÂY
XÛÛÛÛÜHÂÛÛÝPØ\H\Ë[\ÛÝË]Y\TÙ[XÝÜKXØ\NÂPØ\ËÝ[OËÙ]Ü\JK][KXÛÛÜXÛÛÛÛÜ[\Ü[NÂB]\ÜYÚ[[\]YØ[
\ËÚ[ÙYÜÊNÂBBJNÂKËÈ[Ý[HÛÚÈÈ\]HHÝ]HYÙHÚ]Ý\ÝÛHÝ[[Â[Ý[Ý]PYÙTÝ[[ÒÛÚÊ
HÂÝ\ÝÛQ[[Y[ËÚ[Y[Y
Ý]KXYÙHK[

HOÂÛÛÝÝ]PYÙHHÝ\ÝÛQ[[Y[ËÙ]
Ý]KXYÙHNÂY
\Ý]PYÙJH]\ÂY
Ý]PYÙKÝÝ\OË\]Y
HÂÛÛÝÜYÚ[[\]YHÝ]PYÙKÝÝ\K\]YÂÝ]PYÙKÝÝ\K\]YH[Ý[ÛÝ\ÝÛU\]Y
Ú[ÙYÜÊHÂY
XÚ[ÙYÜË\ÊÝ]SØJHÂ]\ÜYÚ[[\]YØ[
\ËÚ[ÙYÜÊNÂBÛÛÝÛÛÜH\ËÝ]SØË]X]\ÏËXÛÛØÛÛÜÂÛÛÝ\ÔXÝ\HHH]\ËÝ]SØË]X]\ÏË[]WÜXÝ\NÂY
ÛÛÜ	Z\ÔXÝ\JHÂ\ËÝ[KXÚÙÜÝ[[XYÙHHÂ\ËÜÚÝÒXÛÛHYNÂ\ËÚXÛÛÝ[HHÈÛÛÜNÂB]\ÜYÚ[[\]YØ[
\ËÚ[ÙYÜÊNÂNÂBJNÂKËÈ[Ý[[ÛÚÜÂ[Ý[Ý\ÝÛRÛÚÜÊ
HÂ\Ë[Ý[[\]P]X]\ÒÛÚÊ
NÂ\Ë[Ý[[]PØ\Ý[[ÒÛÚÊ
NÂ\Ë[Ý[]ÛØ\Ý[[ÒÛÚÊ
NÂ\Ë[Ý[[PØ\Ý[[ÒÛÚÊ
NÂ\Ë[Ý[Ý]PYÙTÝ[[ÒÛÚÊ
NÂK\Þ[È[]

HÂY
\Ë[]ÛJH]\ÂÛÛÝXZ[H\ËYÚÜÚYÝÊØÝ[Y[ÛYKX\ÜÚ\Ý[NÂ]ØZ]]ÈÛZ\ÙJ
\ÛÛJHOÂÛÛÝ[\[YHÙ][\[


HOÂY
XZ[Ë\ÜÏËÝ]\ÊHÂÛX\[\[
[\[Y
NÂ\ÛÛJ
NÂBKL
NÂJNÂ\Ë[Ý[CustomHooks();
    this.initDone = true;

    window.CUSTOM_UI_LIST = window.CUSTOM_UI_LIST  || [];
    window.CUSTOM_UI_LIST.push({
      name: Name,
      version: `${Version} ${Description}`,
      url: Url
    });
  },

  // Evaluate a template expression (compiled functions are cached per template body)
  computeTemplate(template, hass, entities, entity, attributes, attribute, state) {
    const functionBody =
      template.indexOf("return") >= 0 ? template : `return \`${template}\`;`;

    try {
      let fn = this._templateCache.get(functionBody);
      if (!fn) {
        fn = new Function(
          "hass",
          "entities",
          "entity",
          "attributes",
          "attribute",
           "state",
          functionBody
       );
        this._templateCache.set(functionBody, fn);
      }
      return fn(hass, entities, entity, attributes, attribute, state);
    } catch (e) {
      console.warn(`${e.name}: ${e.message} in custom-ui template ${functionBody}`);
      return null;
    }
  }
};

// Initialize the custom-ui component
window.customUI.init();
