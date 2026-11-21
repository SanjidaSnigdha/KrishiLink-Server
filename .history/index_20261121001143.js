const express = require("express");
const cors = require("cors");
require("dotenv").config();
const jwt = require("jsonwebtoken");
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const app = express();
const admin = require("firebase-admin");

const port = process.env.PORT || 3000;

const serviceAccount = require("./krishilink-fcf59-firebase-adminsdk-fbsvc-e9d218c0a5.json");

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// middleware
app.use(cors());
app.use(express.json());

const logger = (req, res, next) => {
  console.log("logging info");
  next();
};

const verifyFirebaseToken = async (req, res, next) => {
  console.log("in the verify middleware", req.headers.authorization);
  if (!req.headers.authorization) {
    // do not allow to go
    return res.status(401).send({ message: "unauthorized access" });
  }
  const token = req.headers.authorization.split(" ")[1];
  if (!token) {
    return res.status(401).send({ message: "unauthorized access" });
  }
  // verify token

  try {
    const userInfo = await admin.auth().verifyIdToken(token);
    req.token_email = userInfo.email;
    console.log("after token validation", userInfo);
    next();
  } catch {
    return res.status(401).send({ message: "unauthorized access" });
  }
};

const verifyJWTToken = async (req, res, next) => {
  const authorization = req.headers.authorization;
  if (!authorization) {
    return res.status(401).send({ message: "unauthorized access" });
  }
  const token = authorization.split(" ")[1];
  if (!token) {
    return res.status(401).send({ message: "unauthorized access" });
  }

  // verify token
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    console.log("after decode token", decoded);
    req.token_email = decoded.email;
    next();
  } catch {
    return res.status(401).send({ message: "unauthorized access" });
  }
};

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.cdjooie.mongodb.net/?appName=Cluster0`;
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

    // Crops related API

    app.get("/crops", async (req, res) => {
      // const projectFields = { _id: 0, type: 1 };

      console.log(req.query);
      const email = req.query.email;
      const query = {};
      if (email) {
        query.email = email;
      }

      const cursor = cropsCollection.find(query);
      const result = await cursor.toArray();
      res.send(result);
    });

    app.get("/latest-crops", async (req, res) => {
      const cursor = cropsCollection.find().sort({ pricePerUnit: 1 });
      const result = await cursor.toArray();
      res.send(result);
    });

    app.get("/crops/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: id };
      const result = await cropsCollection.findOne(query);
      res.send(result);
    });

    app.post("/crops", async (req, res) => {
      const newCrops = req.body;
      const result = await cropsCollection.insertOne(newCrops);
      res.send(result);
    });

    // PATCH API

    app.patch("/crops/:id", async (req, res) => {
      const id = req.params.id;
      const updatedCrop = req.body;
      const query = { _id: new ObjectId(id) };
      const update = {
        $set: {
          name: updatedCrop.name,
          price: updatedCrop.price,
        },
      };
      const result = await cropsCollection.updateOne(query, update);
      res.send(result);
    });

    // DELETE API
    app.delete("/crops/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await cropsCollection.deleteOne(query);
      res.send(result);
    });

    // bids related apis

    app.get("/crops/bids/:cropId", verifyFirebaseToken, async (req, res) => {
      const cropId = req.params.cropId;
      const query = { crops: cropId };
      const cursor = bidsCollection.find(query).sort({ bid_price: -1 });
      const result = await cursor.toArray();
      res.send(result);
    });

    app.get("/bids", logger, verifyFirebaseToken, async (req, res) => {
      console.log("headers", req);

      const email = req.query.email;

      const query = {
        buyer_email: email,
      };
      if (email !== req.token_email) {
        return res.status(403).send({ message: "forbidden access" });
      }

      console.log("Email:", email);
      console.log("Query:", query);

      const result = await bidsCollection.find(query).toArray();

      res.send(result);
    });

    app.post("/bids", async (req, res) => {
      const newPost = req.body;
      console.log("Received bid:", newPost);

      const result = await bidsCollection.insertOne(newPost);
      res.send(result);
    });

    app.delete("/bids/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await bidsCollection.deleteOne(query);
      res.send(result);
    });

    // jwt related apis
    app.post("/getToken", (req, res) => {
      const loggedUser = req.body;
      const token = jwt.sign(loggedUser, process.env.JWT_SECRET, {
        expiresIn: "1h",
      });
      res.send({ token: token });
    });

    // USERS API
    app.post("/users", async (req, res) => {
      const newUser = req.body;

      const email = req.body.email;
      const query = { email: email };
      const existingUser = await usersCollection.findOne(query);
      if (existingUser) {
        res.send({
          message: "user already exists.do not need to insert again",
        });
      } else {
        const result = await usersCollection.insertOne(newUser);
        res.send(result);
      }
    });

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

    app.post("/posts", async (req, res) => {
      const newPost = req.body;
      const result = await postsCollection.insertOne(newPost);
      res.send(result);
    });

    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. you successfully connected to MongoDB!",
    );
  } catch {}
}
run().catch(console.dir);

app.listen(port, () => {
  console.log(`Smart server is running on port: ${port}`);
});
