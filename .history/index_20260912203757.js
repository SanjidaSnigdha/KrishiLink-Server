const express = require("express");
const cors = require("cors");
const { MongoClient, ServerApiVersion } = require("mongodb");
const app = express();
const port = process.env.PORT || 3000;

// middleware
app.use(cors());
app.use(express.json());

const uri =
  "mongodb+srv://<db_username>:mongodb+srv://<db_username>:<db_password>@cluster0.cdjooie.mongodb.net/?appName=Cluster0@cluster0.cdjooie.mongodb.net/?appName=Cluster0";

app.get("/", (req, res) => {
  res.send("Smart server is running");
});

app.listen(port, () => {
  console.log(`Smart server is running on port: ${port}`);
});
