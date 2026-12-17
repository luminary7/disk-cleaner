{
  "targets": [{
    "target_name": "directory",
    "sources": ["directory.cpp"],
    "include_dirs": ["<!@(node -p \"require('node-addon-api').include\")"],
    "defines": ["NAPI_VERSION=8", "NOMINMAX", "WIN32_LEAN_AND_MEAN", "NAPI_CPP_EXCEPTIONS"],
    "msvs_settings": {
      "VCCLCompilerTool": {
        "ExceptionHandling": 1,
        "AdditionalOptions": ["/utf-8"]
      }
    }
  }]
}
