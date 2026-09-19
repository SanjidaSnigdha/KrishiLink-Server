const express = require("express");
const cors = require("cors");
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const app = express();
const port = process.env.PORT || 3000;

// middleware
app.use(cors());
app.use(express.json());

const uri =
  "mongodb+srv://krishilinkUser:XR7c9rslwXffqnub@cluster0.cdjooie.mongodb.net/?appName=Cluster0";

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

    // GET API

    app.get("/crops", async (req, res) => {
      const cursor = cropsCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    });

    app.get('/crops/:id', async(req,res)=>{
      const id = req.params.id;
      const query = {-id:
       new ObjectId(id)}
       const result = await cropsCollection.findOne(query);
       res.send(result);
    })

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
