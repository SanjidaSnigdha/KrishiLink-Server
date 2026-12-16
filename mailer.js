// Sends the "you won" email through Gmail using an App Password.
const sendWinnerEmail = async (crop) => {
  const { EMAIL_USER, EMAIL_PASS } = process.env;
  if (!EMAIL_USER || !EMAIL_PASS) {
    throw new Error("EMAIL_USER / EMAIL_PASS are missing in .env");
  }
  const nodemailer = require("nodemailer");
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user: EMAIL_USER, pass: EMAIL_PASS },
  });

  await transporter.sendMail({
    from: `"KrishiLink" <${EMAIL_USER}>`,
    to: crop.highestBidderEmail,
    subject: `You won the bid for ${crop.name}`,
    text: [
      `Hello ${crop.highestBidderName},`,
      "",
      `Congratulations! Your bid was the highest for "${crop.name}".`,
      `Your winning price: ${crop.highestBid} BDT per kg`,
      `Quantity: ${crop.quantity} kg`,
      `Location: ${crop.location}`,
      "",
      `Please contact the farmer, ${crop.sellerName}, at ${crop.sellerEmail}.`,
      "",
      "KrishiLink",
    ].join("\n"),
  });
};

module.exports = { sendWinnerEmail };
