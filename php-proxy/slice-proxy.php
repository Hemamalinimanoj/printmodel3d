<?php
/* Put this on your PHP/MySQL website. The browser calls THIS file; this file calls your VPS slice server with the secret API key,
   so the key is never visible in the browser. In index.html set:  var SLICE_ENDPOINT = "slice-proxy.php";  */
$SLICE_URL = 'https://slice.yourdomain.com/slice';   // your VPS address
$API_KEY   = 'PUT_YOUR_SECRET_KEY_HERE';              // same value as API_KEY on the VPS

header('Content-Type: application/json');
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || empty($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) {
  http_response_code(400); echo json_encode(['ok' => false, 'error' => 'No file']); exit;
}
$post = [
  'file'   => new CURLFile($_FILES['file']['tmp_name'], 'application/octet-stream', $_FILES['file']['name']),
  'layer'  => $_POST['layer'] ?? '0.2',
  'infill' => $_POST['infill'] ?? '20',
  'mat'    => $_POST['mat'] ?? 'PLA',
];
$ch = curl_init($SLICE_URL);
curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $post, CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => ['X-API-KEY: ' . $API_KEY], CURLOPT_TIMEOUT => 300]);
$out = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); $err = curl_error($ch); curl_close($ch);
if ($out === false) { http_response_code(502); echo json_encode(['ok' => false, 'error' => 'Slice server unreachable']); exit; }
http_response_code($code ?: 500); echo $out;
