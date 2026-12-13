package app.planner.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert

/**
 * Records are stored as JSON, keyed by (type, id), exactly like the sync server.
 * The app keeps everything in memory; Room is only the durable copy. Storing JSON
 * keeps fields written by a newer client intact through an edit on this one.
 */
@Entity(tableName = "records", primaryKeys = ["type", "id"])
data class RecordRow(
    val type: String,
    val id: String,
    val json: String,
    val updatedAt: Long,
    val deviceId: String,
    val deleted: Boolean,
)

@Entity(tableName = "outbox", primaryKeys = ["key"])
data class OutboxRow(val key: String)

@Dao
interface PlannerDao {
    @Query("SELECT * FROM records")
    suspend fun all(): List<RecordRow>

    @Upsert
    suspend fun upsert(rows: List<RecordRow>)

    @Query("SELECT * FROM outbox")
    suspend fun outbox(): List<OutboxRow>

    @Upsert
    suspend fun addOutbox(rows: List<OutboxRow>)

    @Query("DELETE FROM outbox WHERE `key` IN (:keys)")
    suspend fun removeOutbox(keys: List<String>)
}

@Database(entities = [RecordRow::class, OutboxRow::class], version = 1, exportSchema = true)
abstract class PlannerDb : RoomDatabase() {
    abstract fun dao(): PlannerDao

    companion object {
        fun open(context: Context): PlannerDb =
            Room.databaseBuilder(context, PlannerDb::class.java, "planner.db").build()
    }
}
