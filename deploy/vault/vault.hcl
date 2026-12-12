# Vault on the office server: file storage on a Docker volume, reachable only
# on the internal Docker network. TLS is not needed inside that network.
storage "file" {
  path = "/vault/file"
}

listener "tcp" {
  address     = "0.0.0.0:8200"
  tls_disable = true
}

ui            = false
disable_mlock = false
api_addr      = "http://vault:8200"
