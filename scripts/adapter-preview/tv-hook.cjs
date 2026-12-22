// The TV distribution uses a prerelease version for the same reviewed RN patch.
// Restrict this correction to the one lists package shipped by that distribution.
module.exports = {
  hooks: {
    readPackage(pkg) {
      if (
        pkg.name === "@react-native-tvos/virtualized-lists" &&
        pkg.version === "0.88.1-0" &&
        pkg.peerDependencies?.["react-native"] === "0.88.1"
      ) {
        pkg.peerDependencies["react-native"] = "0.88.1 || 0.88.1-0";
      }
      return pkg;
    },
  },
};
