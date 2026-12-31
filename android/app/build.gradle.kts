import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The same version as the desktop app: 1.2.3 becomes 10203.
val appVersion = (JsonSlurper().parse(file("../../package.json")) as Map<*, *>)["version"] as String
val keyFile: String? = System.getenv("ANDROID_KEY_FILE")

android {
    namespace = "io.github.monke8555.captioned"
    compileSdk = 36
    defaultConfig {
        applicationId = "io.github.monke8555.captioned"
        minSdk = 26
        targetSdk = 36
        versionName = appVersion
        val updates = findProperty("updates") ?: "https://github.com/monke8555/Captioned/releases/latest/download"
        buildConfigField("String", "UPDATES", "\"$updates\"")
        versionCode = appVersion.split(".").fold(0) { n, part -> n * 100 + part.toInt() }
    }
    buildFeatures.buildConfig = true
    // Android only installs an update that is signed with the same key as the version before it.
    if (keyFile != null) {
        signingConfigs.create("release") {
            storeFile = file(keyFile)
            storePassword = System.getenv("ANDROID_KEY_PASSWORD")
            keyAlias = "captioned"
            keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
        }
        buildTypes.getByName("release").signingConfig = signingConfigs.getByName("release")
    }
    // The app comes with the desktop app's captions.
    sourceSets["main"].assets.srcDir("../../src")
    androidResources.ignoreAssetsPattern = "!*.html:!*.js:!*.css"
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { jvmToolchain(17) }

dependencies { testImplementation("junit:junit:4.13.2") }
