const {buildSchema} = require("graphql");
const {typeDefs: restaurantTypeDefs} = require("./restaurantSchema");
const {typeDefs: mosqueTypeDefs} = require("./mosqueSchema");
const {typeDefs: eNumberTypeDefs} = require("./eNumberSchema");

// The API has no authentication, so write operations are only exposed when the
// database is the local Firestore emulator, never on the deployed API.
const allowWrites = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

const mutationTypeDefs = `
    type Mutation {
        createRestaurant(restaurantInput: RestaurantInput): Restaurant
        createMosque(mosqueInput: MosqueInput): Mosque
        createENumber(input: ENumberInput!): ENumber
    }
`;

const mainSchema = `
    ${restaurantTypeDefs}
    ${mosqueTypeDefs}
    ${eNumberTypeDefs}

    type Query {
        restaurants(country: String!, prefectures:
        [String!], limit: Int!, offset: Int!): [Restaurant]

        allrestaurant(country:String!): [Restaurant]

        mosques(country: String!, prefectures:
        [String!], limit: Int!, offset: Int!): [Mosque]

        allMosques(country:String!): [Mosque]

        enumbers: [ENumber!]!

        getRestaurantPrefectures(country: String!): [String!]!
        
        getMosquesPrefectures(country: String!): [String!]!
    }

    ${allowWrites ? mutationTypeDefs : ""}

    schema {
        query: Query
        ${allowWrites ? "mutation: Mutation" : ""}
    }
`;

module.exports = buildSchema(mainSchema);
