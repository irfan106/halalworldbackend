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
  };
};

const isTooLong = (query) =>
  typeof query === "string" && query.length > MAX_LENGTH;

// Mistakes in the question are explained. Ours stay in the log.
const hideOurErrors = (error) => {
  if (!error.originalError) return {message: error.message};
  console.error("A list failed:", error.originalError.message);
  return {message: "The list couldn't be loaded."};
};

module.exports = {
  hideOurErrors,
  isTooLong,
  liveRules: [limitFields, NoSchemaIntrospectionCustomRule],
  limitFields,
};
