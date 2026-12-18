plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "com.priorityalerts.mobile"
    compileSdk = flutter.compileSdkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    defaultConfig {
        applicationId = "com.priorityalerts.mobile"
        minSdk = 26
        targetSdk = 35
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }
    val previewKey = rootProject.file(".local-debug.keystore")
    if (previewKey.isFile) signingConfigs.getByName("debug").storeFile = previewKey
    buildTypes {
        getByName("release") {
            // Local preview signing. Replace with your upload key when publishing.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
}

flutter { source = "../.." }
