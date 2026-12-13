package app.planner.core

import java.security.SecureRandom

private val random = SecureRandom()

/** UUIDv7: 48-bit ms timestamp + random bits. */
fun uuidv7(now: Long = System.currentTimeMillis()): String {
    val b = ByteArray(16)
    random.nextBytes(b)
    var t = now
    for (i in 5 downTo 0) {
        b[i] = (t and 0xff).toByte()
        t = t shr 8
    }
    b[6] = ((b[6].toInt() and 0x0f) or 0x70).toByte()
    b[8] = ((b[8].toInt() and 0x3f) or 0x80).toByte()
    val h = b.joinToString("") { "%02x".format(it) }
    return "${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}"
}
