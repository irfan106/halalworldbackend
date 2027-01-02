// A question may ask for a list under many names at once: {a: list b: list}.
// A few lines could then make the server send gigabytes, so there is a limit.
const {GraphQLError, NoSchemaIntrospectionCustomRule} = require("graphql");

const MAX_LISTS = 3;
const MAX_FIELDS = 40;
const MAX_LENGTH = 3000;

const limitFields = (context) => {
  let fields = 0;
  let lists = 0;
  return {
    Field: (node) => {
      fields += 1;
      const parent = context.getParentType();
      if (parent && parent.name === "Query") lists += 1;
      if (fields === MAX_FIELDS + 1 || lists === MAX_LISTS + 1) {
        context.reportError(
            new GraphQLError("This question asks for too much at once.", node));
      }
    },
    // A fragment is written once and can be used many times, which would get
    // around the count above. The site doesn't use them.
    FragmentDefinition: (node) => {
      context.reportError(
          new GraphQLError("Write the fields out: no fragments here.", node));
      return false;
    },
  };
};

const isMissing = (value) => value === undefined || value === null;

// Looks at the same text that express-graphql will run: the first `query` in
// the address, or the one in the body. Anything that isn't plain text, or that
// it would have to read by itself, is refused.
const checkQuestion = ({method, url, body}) => {
  const inAddress = new URLSearchParams(url.split("?")[1]).get("query");
  const isForm = typeof body === "object" && !Buffer.isBuffer(body);
  if (!isMissing(body) && !isForm) return {status: 400};
  if (method === "POST" && isMissing(body)) return {status: 400};
  const questions = [inAddress, (body || {}).query]
      .filter((text) => !isMissing(text));
  if (questions.some((text) => typeof text !== "string")) return {status: 400};
  const isLong = questions.some((text) => text.length > MAX_LENGTH);
  return {status: isLong ? 413 : 200};
};

// Mistakes in the question are explained. Ours stay in the log.
const hideOurErrors = (error) => {
  if (!error.originalError) return {message: error.message};
  console.error("A list failed:", error.originalError.message);
  return {message: "The list couldn't be loaded."};
};

module.exports = {
  hideOurErrors,
  checkQuestion,
  liveRules: [limitFields, NoSchemaIntrospectionCustomRule],
  limitFields,
};
