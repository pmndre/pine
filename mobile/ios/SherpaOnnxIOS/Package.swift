// swift-tools-version: 5.9
// Local iOS-only wrapper around the official sherpa-onnx v2.0.4 and onnxruntime v1.28.2
// static iOS xcframeworks.
//
// Depending directly on github.com/k2-fsa/sherpa-onnx pulls in github.com/csukuangfj/onnxruntime-libs,
// whose unused macOS xcframework archives contain broken nested symlinks
// (onnxruntime.framework/Versions/A/Resources/Resources) that Xcode 27's SwiftPM refuses to extract
// even when building solely for iOS. Pinning the two iOS static binary targets directly avoids
// downloading or extracting the macOS and visionOS archives while keeping the exact upstream binaries
// and SHA-256 checksums.
import PackageDescription

let package = Package(
	name: "SherpaOnnxIOS",
	platforms: [
		.iOS(.v17),
	],
	products: [
		.library(name: "sherpa-onnx", targets: ["SherpaOnnx"]),
	],
	targets: [
		.binaryTarget(
			name: "SherpaOnnxIOS",
			url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/xcframework/sherpa-onnx-v2.0.4-ios-static.xcframework.zip",
			checksum: "4a4e58ea56acfb240003cb2fcf15c88117b3afbc75e779ab7fa12c7a005c8979"
		),
		.binaryTarget(
			name: "OnnxruntimeIOS",
			url: "https://github.com/csukuangfj/onnxruntime-libs/releases/download/v1.28.2/onnxruntime-ios-static-xcframework-1.28.2.xcframework.zip",
			checksum: "2c2299acbb461d26d4bac4bc85985d40e7c7177ed6072703ae0846d88b0b4599"
		),
		.target(
			name: "SherpaOnnx",
			dependencies: [
				"SherpaOnnxIOS",
				"OnnxruntimeIOS",
			],
			linkerSettings: [
				.linkedFramework("CoreFoundation"),
				.linkedFramework("Foundation"),
				.linkedFramework("CoreML"),
				.linkedLibrary("c++"),
			]
		),
	]
)
