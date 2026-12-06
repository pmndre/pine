# The Pine app for Homebrew, from this repository as a tap, until homebrew/cask takes it under the
# same name: then this folder goes and tap_migrations.json sends installs there. The version stays
# where it is between releases on purpose: the app updates itself (auto_updates), so a new install
# starts at this version and moves to the latest at once, and no release has to commit here.
cask "pmndre-pine" do
  arch arm: "arm64", intel: "x64"

  version "0.78.0"
  sha256 arm:   "6d20dd9de4e0b2c9ca80268e701c025a2ef09c5ec97535394b405cc2686e522a",
         intel: "753ab27fb234a47813c2a81cac6265d1c1a9a69213ea705a283777fae867e454"

  url "https://github.com/pmndre/pine/releases/download/v#{version}/Pine-#{version}-#{arch}.dmg"
  name "Pine"
  desc "Event-driven multi-agent daemon and its desktop app"
  homepage "https://github.com/pmndre/pine"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on macos: :ventura

  app "Pine.app"

  zap trash: [
    "~/Library/Application Support/Pine",
    "~/Library/Caches/dev.pine.desktop",
    "~/Library/Caches/dev.pine.desktop.ShipIt",
    "~/Library/HTTPStorages/dev.pine.desktop",
    "~/Library/Preferences/dev.pine.desktop.plist",
    "~/Library/Saved Application State/dev.pine.desktop.savedState",
  ]
end
