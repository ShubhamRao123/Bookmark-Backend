const ShortLink = require("../schema/link.schema");
const User = require("../schema/user.schema");
const { sendReminderEmail } = require("./brevo");

const POLL_INTERVAL_MS = 30_000;
const CLAIM_TIMEOUT_MS = 5 * 60_000;
const BATCH_SIZE = 50;
let isProcessing = false;

const processDueReminders = async () => {
  if (isProcessing) return;
  isProcessing = true;

  try {
    const now = new Date();
    const staleClaimBefore = new Date(now.getTime() - CLAIM_TIMEOUT_MS);
    const dueLinks = await ShortLink.find({
      reminderAt: { $lte: now },
      $or: [
        { reminderStatus: "pending" },
        {
          reminderStatus: "sending",
          reminderClaimedAt: { $lte: staleClaimBefore },
        },
      ],
    })
      .select("_id")
      .sort({ reminderAt: 1 })
      .limit(BATCH_SIZE)
      .lean();

    for (const dueLink of dueLinks) {
      const claimedAt = new Date();
      const claimedLink = await ShortLink.findOneAndUpdate(
        {
          _id: dueLink._id,
          reminderAt: { $lte: claimedAt },
          $or: [
            { reminderStatus: "pending" },
            {
              reminderStatus: "sending",
              reminderClaimedAt: { $lte: staleClaimBefore },
            },
          ],
        },
        { $set: { reminderStatus: "sending", reminderClaimedAt: claimedAt } },
        { new: true }
      );

      if (!claimedLink) continue;

      try {
        const link = await ShortLink.findOne({
          _id: claimedLink._id,
          reminderStatus: "sending",
          reminderClaimedAt: claimedAt,
        }).lean();
        if (!link) continue;

        const user = await User.findById(link.userId)
          .select("name email")
          .lean();
        if (!user?.email) {
          await ShortLink.updateOne(
            {
              _id: link._id,
              reminderStatus: "sending",
              reminderClaimedAt: claimedAt,
            },
            { $set: { reminderStatus: "failed" }, $unset: { reminderClaimedAt: 1 } }
          );
          console.error(`Reminder recipient not found for link ${link.shortCode}`);
          continue;
        }

        await sendReminderEmail({ email: user.email, name: user.name, link });
        await ShortLink.updateOne(
          {
            _id: link._id,
            reminderStatus: "sending",
            reminderClaimedAt: claimedAt,
          },
          {
            $set: { reminderStatus: "sent", reminderSentAt: new Date() },
            $unset: { reminderClaimedAt: 1 },
          }
        );
      } catch (error) {
        await ShortLink.updateOne(
          {
            _id: claimedLink._id,
            reminderStatus: "sending",
            reminderClaimedAt: claimedAt,
          },
          { $set: { reminderStatus: "pending" }, $unset: { reminderClaimedAt: 1 } }
        );
        console.error(
          `Unable to send reminder for link ${claimedLink.shortCode}:`,
          error
        );
      }
    }
  } catch (error) {
    console.error("Reminder scheduler failed:", error);
  } finally {
    isProcessing = false;
  }
};

const startReminderScheduler = () => {
  if (!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) {
    console.error(
      "Reminder scheduler not started: configure BREVO_API_KEY and BREVO_SENDER_EMAIL"
    );
    return;
  }

  void processDueReminders();
  setInterval(() => void processDueReminders(), POLL_INTERVAL_MS);
};

module.exports = { processDueReminders, startReminderScheduler };
