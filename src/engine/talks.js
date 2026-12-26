/**
 * 台本の変換 — 日本語の台本（talks/*.txt）を、窓が読む形（scenario/*.json）にする
 *
 *   import './talks.js';
 *   const { talks, errors } = globalThis.kitsuneTalks.compile(台本の文字, define.txt の文字);
 *
 * 組み立て（vite-plugin-talks.js）と確認ツール（tools/converter.html）が、どちらもこれを使う。
 * export を書かないのは、converter.html をダブルクリックで開けるようにしておくため。
 * ブラウザは、手元の頁から export のあるファイルを読ませてくれない。
 */
(() => {

// ===== defineパーサー =====
function parseDefine(text) {
  const table = () => Object.create(null); // どんな名前を付けても、JS が元から持つ名前とぶつからない
  const define = {
    characters: table(),
    expressions: table(),
    directions: table(),
    positions: table(),
  };

  const sectionMap = {
    'キャラクター定義': 'characters',
    '表情定義': 'expressions',
    '向き定義': 'directions',
    '配置定義': 'positions',
  };

  let currentSection = null;

  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const sectionMatch = trimmed.match(/^【(.+?)】$/);
    if (sectionMatch) {
      const key = sectionMap[sectionMatch[1]];
      if (key) currentSection = key;
      continue;
    }

    if (currentSection) {
      const kvMatch = trimmed.match(/^(.+?)\s*[:：]\s*(.+)$/);
      if (kvMatch) {
        define[currentSection][kvMatch[1].trim()] = kvMatch[2].trim();
      }
    }
  }

  return define;
}

// ===== トリガー変換 =====
const TIME_SLOTS = {
  '深夜': 'deep_night',
  '朝': 'morning',
  '昼': 'noon',
  '午後': 'afternoon',
  '夕方': 'evening',
  '夜': 'night',
  // 次の二つは、時計ではなく空の見出し。季節の日の出・日の入りに合わせて流れる
  '朝焼け': 'sunrise',
  '夕焼け': 'sunset',
};

const DOW_MAP = {
  '日曜日': 'dow0', '月曜日': 'dow1', '火曜日': 'dow2',
  '水曜日': 'dow3', '木曜日': 'dow4', '金曜日': 'dow5', '土曜日': 'dow6',
};

// 手のしぐさ。向きの欄に「・」で足す（例「正面・腰に手」。向きを変えないなら「腰に手」だけでもよい）。
// 今のところ、動くのは VRM の子だけ。次に書くまで続き、「普段」で、その子のふだんのポーズ（world.json の usualPose。無ければ腕を下ろす）に戻る
const POSES = {
  '普段': 'usual',
  '手を下ろす': 'down',
  '手を振る': 'wave',
  '腰に手': 'hip',
  '手を後ろに': 'behind',
  '頬に手': 'cheek',
  '考える': 'think',
  '口に手': 'mouth',
  '咳払い': 'cough',
  '指先を合わせる': 'fingertips',
  '首傾げ': 'tilt',
  '拍手': 'clap',
};

/** 向きの欄を読む。{ base, pose, unknown } */
function readDirection(text, directions) {
  const read = {};
  if (directions[text]) return { base: directions[text] };
  for (const part of text.split('・').map((p) => p.trim()).filter(Boolean)) {
    if (directions[part] && !read.base) read.base = directions[part];
    else if (Object.hasOwn(POSES, part) && !read.pose) read.pose = POSES[part];
    else return { unknown: part };
  }
  return read;
}

function convertTrigger(triggerJa) {
  if (triggerJa.includes('・')) {
    return triggerJa.split('・').map(p => convertSingleTrigger(p.trim())).join('×');
  }
  return convertSingleTrigger(triggerJa);
}

function convertSingleTrigger(t) {
  if (t === '条件なし') return 'any';
  if (TIME_SLOTS[t]) return TIME_SLOTS[t];
  if (DOW_MAP[t]) return DOW_MAP[t];
  const monthMatch = t.match(/^(\d{1,2})月$/);
  if (monthMatch) return `m${monthMatch[1]}`;
  const dateMatch = t.match(/^\d{1,2}\/\d{1,2}$/);
  if (dateMatch) return t;
  return t;
}

// ===== シナリオパーサー =====
function parseScenario(text, define) {
  const talks = [];
  let currentTrigger = null;
  let currentScenes = [];
  const errors = [];
  let lineNum = 0;

  function flushTalk() {
    if (currentTrigger && currentScenes.length > 0) {
      talks.push({ trigger: currentTrigger, scenes: currentScenes });
    }
    currentScenes = [];
  }

  for (const line of text.split('\n')) {
    lineNum++;
    // 継続行（全角スペースで始まる）— trim より先に判定
    if (line.startsWith('　') && currentScenes.length > 0) {
      const lastCmd = currentScenes[currentScenes.length - 1];
      if (lastCmd && lastCmd.text != null) {
        // 全角スペースのみの行は空行として扱う
        const content = line.trim().replace(/^\u3000+$/, '');
        lastCmd.text += '\n' + content;
        continue;
      }
    }

    const trimmed = line.trim();
    if (!trimmed) continue;

    // コメント行
    if (trimmed.startsWith('//')) continue;

    // トリガーヘッダ
    const triggerMatch = trimmed.match(/^【(.+?)】$/);
    if (triggerMatch) {
      flushTalk();
      currentTrigger = convertTrigger(triggerMatch[1]);
      continue;
    }

    if (!currentTrigger) {
      errors.push(`${lineNum}行目: トリガー（【】）の前にコマンドがあります`);
      continue;
    }

    // 待機コマンド
    const waitMatch = trimmed.match(/^待機\s*[:：]\s*(\d+)$/);
    if (waitMatch) {
      currentScenes.push({ wait: parseInt(waitMatch[1]) });
      continue;
    }

    // キャラクターコマンド
    const parts = trimmed.split(/[:：]/);
    if (parts.length < 4) {
      errors.push(`${lineNum}行目: 書式エラー`);
      continue;
    }

    const posJa = parts[0].trim();
    const charJa = parts[1].trim();
    const dirJa = parts[2].trim();
    const exprJa = parts[3].trim();
    // セリフの中の「:」と「：」は、書かれたまま残す
    const textContent = trimmed.replace(/^(?:[^:：]*[:：]){3}[^:：]*[:：]?/, '').trim();

    const command = {};

    // 配置
    const posEn = define.positions[posJa];
    if (!posEn) {
      errors.push(`${lineNum}行目: 未定義の配置「${posJa}」`);
      continue;
    }
    command.position = posEn;

    // キャラ
    if (charJa) {
      let charName = charJa;
      let instant = false;
      if (charName.startsWith('即・')) {
        instant = true;
        charName = charName.slice(2);
      }
      if (charName === '退場') {
        command.character = 'empty';
      } else {
        const charEn = define.characters[charName];
        if (!charEn) {
          errors.push(`${lineNum}行目: 未定義のキャラクター「${charName}」`);
          continue;
        }
        command.character = charEn;
      }
      if (instant) command.transition = 'instant';
    }

    // 向き
    if (dirJa) {
      const { base, pose, unknown } = readDirection(dirJa, define.directions);
      if (unknown) {
        errors.push(`${lineNum}行目: 未定義の向き「${unknown}」`);
        continue;
      }
      if (base) command.base = base;
      if (pose) command.pose = pose;
    }

    // 表情
    if (exprJa) {
      const exprEn = define.expressions[exprJa];
      if (!exprEn) {
        errors.push(`${lineNum}行目: 未定義の表情「${exprJa}」`);
        continue;
      }
      command.expression = exprEn;
    }

    // セリフ
    if (textContent) command.text = textContent;

    currentScenes.push(command);
  }

  flushTalk();
  return { talks, errors };
}

// ===== ID付与 =====
function assignIds(talks) {
  const counter = {};
  for (const talk of talks) {
    const trigger = talk.trigger;
    counter[trigger] = (counter[trigger] || 0) + 1;
    talk.id = `${trigger}_${String(counter[trigger]).padStart(3, '0')}`;
  }
  return talks;
}

/** talks: 変換した台本の一覧。errors: 読めなかった行（行番号つき） */
function compile(text, defineText) {
  const { talks, errors } = parseScenario(text, parseDefine(defineText));
  return { talks: assignIds(talks), errors };
}

globalThis.kitsuneTalks = { compile, poses: POSES };
})();
