/**
 * VRM の中に書かれた利用条件を、日常の言葉にする（VRM 0.x と 1.0）
 *
 * 書いてある事を写すだけで、良い悪いの判断はしない。値は信用しない物として扱い、知らない値はそのまま見せる。
 * 1.0 で省かれている項目は、VRM の決まりにある初めの値で読む。
 */

const text = (value) => {
  const s = typeof value === 'string' ? value.replace(/[\p{Cc}\u2028\u2029]/gu, ' ').trim() : '';
  const chars = [...s];
  return chars.length > 200 ? `${chars.slice(0, 200).join('')}…` : s;
};
const list = (value) => (Array.isArray(value) ? value.slice(0, 10).map(text).filter(Boolean).join('、') : text(value));
const word = (table, value) => (Object.hasOwn(table, value) ? table[value] : text(value) || '書かれていません');
const yes = (value) => (value === true ? 'よい' : 'だめ');

const WHO = {
  OnlyAuthor: '作者だけ', ExplicitlyLicensedPerson: '作者に許された人だけ', Everyone: 'だれでも',
  onlyAuthor: '作者だけ', onlySeparatelyLicensedPerson: '作者に許された人だけ', everyone: 'だれでも',
};
const ALLOW = { Allow: 'よい', Disallow: 'だめ' };

// 0.x の利用条件の名前 → [配り直し, 改変, 作者名の表示]
const UNSAID = '書かれていません';
const LICENSES = {
  Redistribution_Prohibited: ['だめ', UNSAID, UNSAID],
  CC0: ['よい', 'よい', 'なくてもよい'],
  CC_BY: ['よい', 'よい', '必要'],
  CC_BY_NC: ['よい（お金もうけ以外）', 'よい', '必要'],
  CC_BY_SA: ['よい（同じ条件で）', 'よい', '必要'],
  CC_BY_NC_SA: ['よい（お金もうけ以外・同じ条件で）', 'よい', '必要'],
  CC_BY_ND: ['よい', 'だめ', '必要'],
  CC_BY_NC_ND: ['よい（お金もうけ以外）', 'だめ', '必要'],
};

function readOld(meta) {
  const [share, change, credit] = Object.hasOwn(LICENSES, meta.licenseName) ? LICENSES[meta.licenseName] : [UNSAID, UNSAID, UNSAID];
  return {
    name: text(meta.title),
    rows: [
      ['作者', text(meta.author) || UNSAID],
      ['この子を使える人', word(WHO, meta.allowedUserName)],
      ['配り直し', share],
      ['改変', change],
      ['作者名の表示', credit],
      ['お金の関わる使い方', word(ALLOW, meta.commercialUssageName)],
      ['暴力的な表現', word(ALLOW, meta.violentUssageName)],
      ['性的な表現', word(ALLOW, meta.sexualUssageName)],
      ['利用条件の名前', text(meta.licenseName)],
      ['くわしい条件', [text(meta.otherLicenseUrl), text(meta.otherPermissionUrl)].filter(Boolean).join('、')],
      ['連絡先', text(meta.contactInformation)],
    ],
  };
}

function readNew(meta) {
  const change = {
    prohibited: 'だめ', allowModification: 'よい（変えた物を配るのはだめ）', allowModificationRedistribution: 'よい（変えた物を配るのもよい）',
  };
  const money = { personalNonProfit: '個人が、もうけなしで使う分だけよい', personalProfit: '個人ならよい', corporation: '会社もよい' };
  return {
    name: text(meta.name),
    rows: [
      ['作者', list(meta.authors) || UNSAID],
      ['この子を使える人', word(WHO, meta.avatarPermission ?? 'onlyAuthor')],
      ['配り直し', yes(meta.allowRedistribution)],
      ['改変', word(change, meta.modification ?? 'prohibited')],
      ['作者名の表示', word({ required: '必要', unnecessary: 'なくてもよい' }, meta.creditNotation ?? 'required')],
      ['お金の関わる使い方', word(money, meta.commercialUsage ?? 'personalNonProfit')],
      ['行きすぎた暴力の表現', yes(meta.allowExcessivelyViolentUsage)],
      ['行きすぎた性的な表現', yes(meta.allowExcessivelySexualUsage)],
      ['政治・宗教の使い方', yes(meta.allowPoliticalOrReligiousUsage)],
      ['反社会的・憎しみの表現', yes(meta.allowAntisocialOrHateUsage)],
      ['権利の表示', text(meta.copyrightInformation)],
      ['くわしい条件', [text(meta.licenseUrl), text(meta.otherLicenseUrl)].filter(Boolean).join('、')],
      ['借りている素材の条件', text(meta.thirdPartyLicenses)],
      ['連絡先', text(meta.contactInformation)],
    ],
  };
}

/** { name, rows: [[見出し, 中身]], warnings: [文], change: 'no' | 'keep' | 'ok' | 'unsaid' }  change: 改変してよいか（keep は、変えた物を配るのはだめ） */
export function readTerms(json) {
  const latest = json.extensions.VRMC_vrm;
  const meta = (latest ?? json.extensions.VRM).meta;
  const terms = latest ? readNew(Object(meta)) : readOld(Object(meta));
  const said = Object.fromEntries(terms.rows);

  const warnings = [];
  if (said.配り直し === 'だめ') {
    warnings.push('この子には「配り直し禁止」と書かれています。窓を公開すると、VRM のファイルは、見に来た人が保存できる状態になります。公開してよいか、作者の利用規約を確かめてください。');
  }
  if (said.改変 === 'だめ') {
    warnings.push('この子には「改変禁止」と書かれています。窓には、VRM を書き換えずにそのまま入れます。');
  }
  const change = { だめ: 'no', よい: 'ok', 'よい（変えた物を配るのはだめ）': 'keep', 'よい（変えた物を配るのもよい）': 'ok' }[said.改変] ?? 'unsaid';
  return { ...terms, change, rows: terms.rows.filter(([, value]) => value), warnings };
}
