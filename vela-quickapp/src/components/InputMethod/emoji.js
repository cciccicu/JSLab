// 字形和顺序取自 jslab-cloud/lib/ai-prompt-emoji.json。
const emojis = [
  '🏠 🔍 ⚙ ➕ ➖ ✖ ✅ ❌ ❓ ❗ ⚠ ℹ 🔄 ▶ ◀ ⏩ ⏪ ⏸ ⏹ ⬆ ⬇ ⬅ ➡ ↔ ↕ ↩ 🔗 📎 📌 📍 🔒 🔓 🔑 🗑 📋 ✂ 📝 ✏',
  '📁 📂 📄 📚 📖 🔖 📦 📥 📤 ✉ 💾 🖼 📷 💻 📱 ☎ 🔋 🔌 💡 🤖 🚀 🐛',
  '🔔 🔕 🔊 🔇 💬 📡 📶 🌐 🔴 🟢 🔵 ⚫ ⚪ ⭐ ✨ 🔥 💧 💤 💯 🆕 🆗 🆘',
  '⌚ ⏰ ⏱ ⌛ 📅 ☀ ⛅ ☁ 🌧 ❄ 🌡 ☔ 🌈 ⚡ 🌙',
  '🎯 🏆 🎉 🎁 🎨 🎮 🎲 🧩 🎵 🎧 🎤 📊 📈 📉 🗺 🧭 🚩 🏢 🏥 🛒 💰 💳 ⚖ 🚗 🚲 ✈',
  '❤ 💔 💪 💊 🌱 🍎 ☕ ⚽ 🏃 👤 👥 😀 😊 😎 🤔 😴 😢 👍 👎 👏 🙏'
].join(' ').split(' ');

export const EMOJI_ROWS = [[], [], []];
emojis.forEach((emoji, index) => EMOJI_ROWS[index % EMOJI_ROWS.length].push({ value: emoji }));
