const { sendWinnerEmail } = require("./mailer");

const RETRY_AFTER_MS = 5 * 60 * 1000;
let running = false;

// Closes every finished auction, then emails winners who have not been emailed yet.
const closeAuctions = async (cropsCollection) => {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    const finished = { status: "open", expiresAt: { $lte: now } };

    await cropsCollection.updateMany(
      { ...finished, highestBidderEmail: { $ne: null } },
      { $set: { status: "sold", emailSent: false } },
    );
    await cropsCollection.updateMany(
      { ...finished, highestBidderEmail: null },
      { $set: { status: "expired" } },
    );

    for (;;) {
      // Lock the crop first so that two servers never send the same email.
      const crop = await cropsCollection.findOneAndUpdate(
        {
          status: "sold",
          emailSent: false,
          $or: [
            { emailLockUntil: null },
            { emailLockUntil: { $lte: new Date() } },
          ],
        },
        { $set: { emailLockUntil: new Date(Date.now() + RETRY_AFTER_MS) } },
        { returnDocument: "after" },
      );
      if (!crop) break;

      try {
        await sendWinnerEmail(crop);
        await cropsCollection.updateOne(
          { _id: crop._id },
          { $set: { emailSent: true } },
        );
      } catch (error) {
        console.error(`Winner email failed for ${crop._id}:`, error.message);
      }
    }
  } finally {
    running = false;
  }
};

module.exports = { closeAuctions };
