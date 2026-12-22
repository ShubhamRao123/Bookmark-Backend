const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const sendReminderEmail = async ({ email, name, link }) => {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;

  if (!apiKey || !senderEmail) {
    throw new Error(
      "BREVO_API_KEY and BREVO_SENDER_EMAIL must be configured to send reminders"
    );
  }

  const senderName = process.env.BREVO_SENDER_NAME || "Bookmark";
  const title = link.remarks || "Your saved link";
  const safeTitle = escapeHtml(title);
  const safeUrl = escapeHtml(link.originalUrl);
  const greeting = name ? `Hi ${escapeHtml(name)},` : "Hello,";
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email, ...(name ? { name } : {}) }],
      subject: `Reminder: ${title}`,
      htmlContent: `<p>${greeting}</p><p>You asked to revisit <strong>${safeTitle}</strong>.</p><p><a href="${safeUrl}">${safeUrl}</a></p>`,
      textContent: `${name ? `Hi ${name},` : "Hello,"}\n\nYou asked to revisit ${title}.\n${link.originalUrl}`,
    }),
  });

  if (!response.ok) {
    const responseText = await response.text();
    throw new Error(
      `Brevo email request failed (${response.status}): ${responseText}`
    );
  }
};

module.exports = { sendReminderEmail };
