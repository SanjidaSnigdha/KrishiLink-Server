const express = require("express");
const cors = require("cors");
require("dotenv").config();
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const app = express();
const admin = require("firebase-admin");
const { closeAuctions } = require("./auctions");

const port = process.env.PORT || 3000;
// 120 minutes = 2 hours. Set AUCTION_MINUTES=2 in .env to test quickly.
const AUCTION_MINUTES = Number(process.env.AUCTION_MINUTES) || 120;

// Credentials are supplied by the hosting environment, never committed to Git.
const firebaseServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (firebaseServiceAccount) {
  let credentials;
  try {
    credentials = JSON.parse(firebaseServiceAccount);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON.");
  }
  admin.initializeApp({ credential: admin.credential.cert(credentials) });
} else {
  // Supports GOOGLE_APPLICATION_CREDENTIALS or a hosting platform identity.
  admin.initializeApp({ credential: admin.credential.applicationDefault() });
}

// middleware
app.use(cors({ exposedHeaders: ["X-Server-Time"] }));
app.use(express.json());
app.use((req, res, next) => {
  // lets the browser countdown follow the server clock
  res.set("X-Server-Time", String(Date.now()));
  next();
});

const verifyFirebaseToken = async (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) {
    return res.status(401).send({ message: "unauthorized access" });
  }
  try {
    const userInfo = await admin.auth().verifyIdToken(token);
    req.token_email = userInfo.email;
    req.token_name = userInfo.name;
    req.token_picture = userInfo.picture;
    next();
  } catch {
    return res.status(401).send({ message: "unauthorized access" });
  }
};

const uri = process.env.MONGODB_URI || (process.env.DB_USER && process.env.DB_PASS
  ? `mongodb+srv://${encodeURIComponent(process.env.DB_USER)}:${encodeURIComponent(process.env.DB_PASS)}@cluster0.cdjooie.mongodb.net/?appName=Cluster0`
  : null);
if (!uri) {
  throw new Error("Set MONGODB_URI or both DB_USER and DB_PASS environment variables.");
}
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});
app.get("/", (req, res) => {
  res.send("Smart server is running");
});

async function run() {
  try {
    await client.connect();

    const db = client.db("krishi_link");
    const cropsCollection = db.collection("crops");
    const bidsCollection = db.collection("bids");
    const postsCollection = db.collection("posts");
    const usersCollection = db.collection("users");

    const requireRole = (role) => async (req, res, next) => {
      const user = await usersCollection.findOne({ email: req.token_email });
      if (user?.role !== role) {
        return res
          .status(403)
          .send({ message: `Only a ${role} can do this.` });
      }
      req.dbUser = user;
      next();
    };
    const farmerOnly = [verifyFirebaseToken, requireRole("farmer")];
    const bidderOnly = [verifyFirebaseToken, requireRole("bidder")];

    // Old crops have text ids, new crops have ObjectIds. Accept both.
    const idQuery = (id) => ({
      _id: { $in: ObjectId.isValid(id) ? [id, new ObjectId(id)] : [id] },
    });
    const liveQuery = () => ({
      status: "open",
      expiresAt: { $gt: new Date() },
    });
    // never show email addresses to the public
    const publicCrop = ({
      sellerEmail,
      highestBidderEmail,
      emailLockUntil,
      ...crop
    }) => crop;

    // Users API

    app.get("/users/me", verifyFirebaseToken, async (req, res) => {
      const user = await usersCollection.findOne({ email: req.token_email });
      res.send({ email: req.token_email, role: user?.role || null });
    });

    // The role is chosen once and can never be changed afterwards.
    app.post("/users", verifyFirebaseToken, async (req, res) => {
      const { role, name } = req.body;
      if (!["farmer", "bidder"].includes(role)) {
        return res.status(400).send({ message: "Choose farmer or bidder." });
      }
      const email = req.token_email;
      await usersCollection.updateOne(
        { email },
        {
          $setOnInsert: {
            email,
            name: req.token_name || name || email,
            image: req.token_picture || null,
          },
        },
        { upsert: true },
      );
      await usersCollection.updateOne(
        { email, role: null },
        { $set: { role } },
      );
      const user = await usersCollection.findOne({ email });
      res.send({ email, role: user.role });
    });

    // Crops related API

    app.get("/crops", async (req, res) => {
      await closeAuctions(cropsCollection);
      const result = await cropsCollection
        .find(liveQuery())
        .sort({ expiresAt: 1 })
        .toArray();
      res.send(result.map(publicCrop));
    });

    app.get("/latest-crops", async (req, res) => {
      const result = await cropsCollection
        .find(liveQuery())
        .sort({ createdAt: -1 })
        .limit(6)
        .toArray();
      res.send(result.map(publicCrop));
    });

    app.get("/my-crops", farmerOnly, async (req, res) => {
      await closeAuctions(cropsCollection);
      const result = await cropsCollection
        .find({ sellerEmail: req.token_email })
        .sort({ createdAt: -1 })
        .toArray();
      res.send(result);
    });

    app.get("/crops/:id", verifyFirebaseToken, async (req, res) => {
      const crop = await cropsCollection.findOne(idQuery(req.params.id));
      const isOwner = crop?.sellerEmail === req.token_email;
      const isTopBidder = crop?.highestBidderEmail === req.token_email;
      const isLive = crop?.status === "open" && crop.expiresAt > new Date();
      if (!crop || !(isLive || isOwner || isTopBidder)) {
        return res
          .status(404)
          .send({ message: "This crop is no longer available." });
      }
      res.send({ ...publicCrop(crop), isOwner });
    });

    app.get("/crops/:id/bids", verifyFirebaseToken, async (req, res) => {
      const crop = await cropsCollection.findOne(idQuery(req.params.id));
      if (!crop) return res.send([]);
      const isOwner = crop.sellerEmail === req.token_email;
      const bids = await bidsCollection
        .find({ cropId: String(crop._id) })
        .sort({ amount: -1 })
        .toArray();
      res.send(
        bids.map(({ bidderEmail, ...bid }) =>
          isOwner ? { ...bid, bidderEmail } : bid,
        ),
      );
    });

    app.post("/crops", farmerOnly, async (req, res) => {
      const text = (value) => String(value || "").trim();
      const name = text(req.body.name);
      const type = text(req.body.type);
      const image = text(req.body.image);
      const location = text(req.body.location);
      const pricePerUnit = Number(req.body.pricePerUnit);
      const quantity = Number(req.body.quantity);

      if (!name || !type || !location || !/^https?:\/\//.test(image)) {
        return res
          .status(400)
          .send({ message: "Fill in every field with a valid image URL." });
      }
      if (!(pricePerUnit > 0) || !(quantity > 0)) {
        return res
          .status(400)
          .send({ message: "Price and quantity must be above 0." });
      }

      await closeAuctions(cropsCollection);
      // An unsold crop must come back with a different price.
      const nameKey = name.toLowerCase();
      const samePrice = await cropsCollection.findOne({
        sellerEmail: req.token_email,
        nameKey,
        pricePerUnit,
        status: "expired",
      });
      if (samePrice) {
        return res.status(400).send({
          message:
            "This crop did not sell at that price. Choose a different price.",
        });
      }

      const now = new Date();
      const result = await cropsCollection.insertOne({
        name,
        nameKey,
        type,
        image,
        location,
        pricePerUnit,
        quantity,
        sellerEmail: req.token_email,
        sellerName: req.dbUser.name,
        createdAt: now,
        expiresAt: new Date(now.getTime() + AUCTION_MINUTES * 60 * 1000),
        status: "open",
        highestBid: null,
        highestBidderEmail: null,
        highestBidderName: null,
        bidCount: 0,
      });
      res.send(result);
    });

    app.delete("/crops/:id", farmerOnly, async (req, res) => {
      const result = await cropsCollection.deleteOne({
        ...idQuery(req.params.id),
        sellerEmail: req.token_email,
        bidCount: 0,
      });
      if (!result.deletedCount) {
        return res
          .status(400)
          .send({ message: "You cannot delete a crop that has bids." });
      }
      res.send(result);
    });

    // Bids related APIs

    app.post("/bids", bidderOnly, async (req, res) => {
      const amount = Number(req.body.amount);
      const cropId = String(req.body.cropId || "");
      if (!(amount > 0)) {
        return res.status(400).send({ message: "Enter a valid amount." });
      }

      // One atomic update, so two bids at the same moment cannot both win.
      const crop = await cropsCollection.findOneAndUpdate(
        {
          ...idQuery(cropId),
          ...liveQuery(),
          pricePerUnit: { $lte: amount },
          $or: [{ highestBid: null }, { highestBid: { $lt: amount } }],
        },
        {
          $set: {
            highestBid: amount,
            highestBidderEmail: req.token_email,
            highestBidderName: req.dbUser.name,
          },
          $inc: { bidCount: 1 },
        },
        { returnDocument: "after" },
      );
      if (!crop) {
        return res.status(400).send({
          message:
            "Bid not accepted. It must be at least the starting price, higher than the current highest bid, and placed before the timer ends.",
        });
      }

      const result = await bidsCollection.insertOne({
        cropId: String(crop._id),
        bidderEmail: req.token_email,
        bidderName: req.dbUser.name,
        amount,
        createdAt: new Date(),
      });
      res.send(result);
    });

    app.get("/my-bids", bidderOnly, async (req, res) => {
      await closeAuctions(cropsCollection);
      const bids = await bidsCollection
        .find({ bidderEmail: req.token_email })
        .sort({ createdAt: -1 })
        .toArray();

      const result = await Promise.all(
        bids.map(async (bid) => {
          const crop = await cropsCollection.findOne(idQuery(bid.cropId));
          const isTop =
            crop?.highestBidderEmail === req.token_email &&
            crop.highestBid === bid.amount;
          const isOpen = crop?.status === "open";
          let status = "lost";
          if (isOpen) status = isTop ? "leading" : "outbid";
          else if (isTop) status = "won";
          return {
            ...bid,
            status,
            cropName: crop?.name || "Removed crop",
            sellerName: crop?.sellerName,
            sellerEmail: status === "won" ? crop.sellerEmail : undefined,
          };
        }),
      );
      res.send(result);
    });

    // Check for finished auctions every 30 seconds.
    setInterval(() => {
      closeAuctions(cropsCollection).catch(console.error);
    }, 30 * 1000);

    // posts related apis
    app.get("/posts", async (req, res) => {
      const email = req.query.email;
      const query = {};
      if (email) {
        query.authorEmail = email;
      }
      const cursor = postsCollection.find(query);
      const result = await cursor.toArray();
      res.send(result);
    });

    app.post("/posts", verifyFirebaseToken, async (req, res) => {
      const newPost = req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? { ...req.body }
        : null;
      if (!newPost) {
        return res.status(400).send({ message: "A valid post body is required." });
      }
      // Never trust a client-supplied author identity.
      newPost.authorEmail = req.token_email;
      newPost.authorName = req.token_name || req.token_email;
      newPost.createdAt = new Date();
      const result = await postsCollection.insertOne(newPost);
      res.send(result);
    });

    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. you successfully connected to MongoDB!",
    );
  } catch (error) {
    console.error("Could not connect to MongoDB:", error.message);
  }
}
run().catch(console.dir);

app.listen(port, () => {
  console.log(`Smart server is running on port: ${port}`);
});
