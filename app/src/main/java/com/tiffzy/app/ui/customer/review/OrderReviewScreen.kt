package com.tiffzy.app.ui.customer.review

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AddAPhoto
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.tiffzy.app.data.model.OrderItemReviewEligibility
import com.tiffzy.app.data.model.UploadedReviewPhoto
import com.tiffzy.app.utils.ImageUtils

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OrderReviewScreen(
    orderId: Int,
    onBack: () -> Unit,
    reviewViewModel: ReviewViewModel = viewModel()
) {
    val state by reviewViewModel.orderUiState.collectAsState()
    val context = LocalContext.current

    LaunchedEffect(orderId) {
        reviewViewModel.loadOrderReviewEligibility(orderId)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            text = "Rate Your Order",
                            fontWeight = FontWeight.Bold,
                            fontSize = 18.sp
                        )
                        state.eligibility?.let { el ->
                            Text(
                                text = "Order #${el.orderNo ?: el.orderId} • ${el.restaurant?.name ?: ""}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
        ) {
            when {
                state.isLoading && state.eligibility == null -> {
                    CircularProgressIndicator(modifier = Modifier.align(Alignment.Center))
                }
                state.eligibility == null -> {
                    Column(
                        modifier = Modifier
                            .align(Alignment.Center)
                            .padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(
                            text = state.error ?: "Unable to load order items",
                            color = MaterialTheme.colorScheme.error
                        )
                        Spacer(Modifier.height(12.dp))
                        Button(onClick = { reviewViewModel.loadOrderReviewEligibility(orderId) }) {
                            Text("Retry")
                        }
                    }
                }
                else -> {
                    val eligibility = state.eligibility!!
                    LazyColumn(
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        if (state.successMessage != null) {
                            item {
                                Surface(
                                    color = Color(0xFFECFDF5),
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        modifier = Modifier.padding(12.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = Color(0xFF059669))
                                        Spacer(Modifier.width(8.dp))
                                        Text(state.successMessage!!, color = Color(0xFF065F46), fontSize = 13.sp)
                                    }
                                }
                            }
                        }

                        if (state.error != null) {
                            item {
                                Surface(
                                    color = Color(0xFFFEF2F2),
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        modifier = Modifier.padding(12.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            state.error!!,
                                            color = Color(0xFF991B1B),
                                            fontSize = 13.sp,
                                            modifier = Modifier.weight(1f)
                                        )
                                        IconButton(onClick = { reviewViewModel.clearBanner() }, modifier = Modifier.size(24.dp)) {
                                            Icon(Icons.Default.Close, contentDescription = "Dismiss", tint = Color(0xFF991B1B))
                                        }
                                    }
                                }
                            }
                        }

                        items(eligibility.items, key = { it.orderItemId }) { item ->
                            OrderItemReviewCard(
                                item = item,
                                uploadedPhotos = state.uploadedPhotosByItem[item.orderItemId].orEmpty(),
                                isUploadingPhoto = state.uploadingPhotoForItemId == item.orderItemId,
                                isSubmitting = state.submittingItemId == item.orderItemId,
                                onPickPhoto = { uri ->
                                    reviewViewModel.uploadPhotoForItem(context, orderId, item.orderItemId, uri)
                                },
                                onRemoveUploadedPhoto = { storageKey ->
                                    reviewViewModel.removeUploadedPhoto(item.orderItemId, storageKey)
                                },
                                onSubmit = { foodRating, packagingRating, deliveryRating, title, description ->
                                    val menuId = item.menuItemId ?: return@OrderItemReviewCard
                                    reviewViewModel.submitItemReview(
                                        orderId = orderId,
                                        orderItemId = item.orderItemId,
                                        menuItemId = menuId,
                                        foodRating = foodRating,
                                        packagingRating = packagingRating,
                                        deliveryRating = deliveryRating,
                                        title = title,
                                        description = description
                                    )
                                },
                                onEdit = { reviewId, foodRating, packagingRating, deliveryRating, title, description, removeIds ->
                                    reviewViewModel.editItemReview(
                                        orderId = orderId,
                                        orderItemId = item.orderItemId,
                                        reviewId = reviewId,
                                        foodRating = foodRating,
                                        packagingRating = packagingRating,
                                        deliveryRating = deliveryRating,
                                        title = title,
                                        description = description,
                                        removeImageIds = removeIds
                                    )
                                }
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun OrderItemReviewCard(
    item: OrderItemReviewEligibility,
    uploadedPhotos: List<UploadedReviewPhoto>,
    isUploadingPhoto: Boolean,
    isSubmitting: Boolean,
    onPickPhoto: (android.net.Uri) -> Unit,
    onRemoveUploadedPhoto: (String) -> Unit,
    onSubmit: (Int, Int?, Int?, String?, String?) -> Unit,
    onEdit: (Int, Int, Int?, Int?, String?, String?, List<Int>) -> Unit
) {
    val existing = item.review
    var isEditing by remember(existing?.id) { mutableStateOf(false) }
    var foodRating by remember(existing?.id) { mutableIntStateOf(existing?.foodRating ?: 0) }
    var packagingRating by remember(existing?.id) { mutableIntStateOf(existing?.packagingRating ?: 0) }
    var deliveryRating by remember(existing?.id) { mutableIntStateOf(existing?.deliveryRating ?: 0) }
    var title by remember(existing?.id) { mutableStateOf(existing?.title ?: "") }
    var description by remember(existing?.id) { mutableStateOf(existing?.description ?: "") }
    var removedExistingImageIds by remember(existing?.id) { mutableStateOf(emptyList<Int>()) }

    val photoPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) onPickPhoto(uri)
    }

    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (!item.image.isNullOrBlank()) {
                    AsyncImage(
                        model = ImageUtils.resolveImageUrl(item.image),
                        contentDescription = item.itemName,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .size(56.dp)
                            .clip(RoundedCornerShape(10.dp))
                    )
                    Spacer(Modifier.width(12.dp))
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(item.itemName, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    if (!item.variantName.isNullOrBlank()) {
                        Text(item.variantName, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Text("Qty: ${item.qty}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (existing != null && existing.isVerifiedPurchase) {
                    Surface(
                        color = Color(0xFFECFDF5),
                        shape = RoundedCornerShape(999.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.Verified, contentDescription = null, tint = Color(0xFF059669), modifier = Modifier.size(14.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Verified", fontSize = 11.sp, color = Color(0xFF065F46), fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }

            Spacer(Modifier.height(12.dp))

            if (existing != null && !isEditing) {
                // Already reviewed summary
                Row(verticalAlignment = Alignment.CenterVertically) {
                    repeat(5) { idx ->
                        Icon(
                            imageVector = if (idx < existing.foodRating) Icons.Default.Star else Icons.Outlined.StarOutline,
                            contentDescription = null,
                            tint = if (idx < existing.foodRating) Color(0xFFF59E0B) else Color.Gray,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    Text("${existing.foodRating}/5 Food Quality", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                }
                if (!existing.title.isNullOrBlank()) {
                    Spacer(Modifier.height(6.dp))
                    Text(existing.title, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                }
                if (!existing.description.isNullOrBlank()) {
                    Spacer(Modifier.height(4.dp))
                    Text(existing.description, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (existing.images.isNotEmpty()) {
                    Spacer(Modifier.height(8.dp))
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(existing.images) { img ->
                            AsyncImage(
                                model = ImageUtils.resolveImageUrl(img.url),
                                contentDescription = "Review photo",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .size(64.dp)
                                    .clip(RoundedCornerShape(8.dp))
                            )
                        }
                    }
                }
                if (existing.canEdit) {
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(onClick = { isEditing = true }) {
                        Icon(Icons.Default.Edit, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Edit Review")
                    }
                }
            } else if (!item.eligible && existing == null) {
                val reasonLabel = when (item.ineligibleReason) {
                    "ITEM_CANCELLED" -> "Cancelled items cannot be reviewed."
                    "ORDER_CANCELLED" -> "Cancelled orders cannot be reviewed."
                    "ORDER_NOT_DELIVERED" -> "Available after order is delivered."
                    else -> "This item is not eligible for review."
                }
                Text(reasonLabel, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                // Submission or Edit Form
                Text("Food Quality Rating *", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                Spacer(Modifier.height(6.dp))
                InteractiveStarRow(
                    rating = foodRating,
                    onRatingSelected = { foodRating = it }
                )

                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Packaging (Optional)", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        InteractiveStarRow(
                            rating = packagingRating,
                            starSize = 24,
                            onRatingSelected = { packagingRating = if (packagingRating == it) 0 else it }
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Delivery (Optional)", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        InteractiveStarRow(
                            rating = deliveryRating,
                            starSize = 24,
                            onRatingSelected = { deliveryRating = if (deliveryRating == it) 0 else it }
                        )
                    }
                }

                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = title,
                    onValueChange = { if (it.length <= 120) title = it },
                    label = { Text("Review title (optional)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = description,
                    onValueChange = { if (it.length <= 2000) description = it },
                    label = { Text("Share your feedback about taste, portion, packaging...") },
                    minLines = 3,
                    maxLines = 5,
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    OutlinedButton(
                        onClick = {
                            photoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                        },
                        enabled = !isUploadingPhoto && uploadedPhotos.size < 5
                    ) {
                        if (isUploadingPhoto) {
                            CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                        } else {
                            Icon(Icons.Default.AddAPhoto, contentDescription = null, modifier = Modifier.size(16.dp))
                        }
                        Spacer(Modifier.width(6.dp))
                        Text(if (isUploadingPhoto) "Uploading..." else "Add Food Photo")
                    }
                    Spacer(Modifier.width(8.dp))
                    Text("${uploadedPhotos.size}/5", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }

                if (existing != null && existing.images.isNotEmpty()) {
                    val keptImages = existing.images.filterNot { removedExistingImageIds.contains(it.id) }
                    if (keptImages.isNotEmpty()) {
                        Spacer(Modifier.height(8.dp))
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(keptImages, key = { it.id }) { img ->
                                Box {
                                    AsyncImage(
                                        model = ImageUtils.resolveImageUrl(img.url),
                                        contentDescription = "Existing photo",
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier
                                            .size(64.dp)
                                            .clip(RoundedCornerShape(8.dp))
                                    )
                                    Box(
                                        modifier = Modifier
                                            .align(Alignment.TopEnd)
                                            .size(20.dp)
                                            .clip(CircleShape)
                                            .background(Color.Black.copy(alpha = 0.7f))
                                            .clickable { removedExistingImageIds = removedExistingImageIds + img.id },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(Icons.Default.Close, contentDescription = "Remove", tint = Color.White, modifier = Modifier.size(12.dp))
                                    }
                                }
                            }
                        }
                    }
                }

                if (uploadedPhotos.isNotEmpty()) {
                    Spacer(Modifier.height(8.dp))
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(uploadedPhotos, key = { it.storageKey }) { photo ->
                            Box {
                                AsyncImage(
                                    model = photo.localUri,
                                    contentDescription = "Uploaded preview",
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier
                                        .size(64.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(8.dp))
                                )
                                Box(
                                    modifier = Modifier
                                        .align(Alignment.TopEnd)
                                        .size(20.dp)
                                        .clip(CircleShape)
                                        .background(Color.Black.copy(alpha = 0.7f))
                                        .clickable { onRemoveUploadedPhoto(photo.storageKey) },
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(Icons.Default.Close, contentDescription = "Remove", tint = Color.White, modifier = Modifier.size(12.dp))
                                }
                            }
                        }
                    }
                }

                Spacer(Modifier.height(14.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (isEditing) {
                        OutlinedButton(
                            onClick = { isEditing = false },
                            modifier = Modifier.weight(1f),
                            enabled = !isSubmitting
                        ) {
                            Text("Cancel")
                        }
                    }
                    Button(
                        onClick = {
                            if (existing != null && isEditing) {
                                onEdit(
                                    existing.id,
                                    foodRating,
                                    packagingRating.takeIf { it in 1..5 },
                                    deliveryRating.takeIf { it in 1..5 },
                                    title,
                                    description,
                                    removedExistingImageIds
                                )
                                isEditing = false
                            } else {
                                onSubmit(
                                    foodRating,
                                    packagingRating.takeIf { it in 1..5 },
                                    deliveryRating.takeIf { it in 1..5 },
                                    title,
                                    description
                                )
                            }
                        },
                        enabled = foodRating in 1..5 && !isSubmitting && !isUploadingPhoto,
                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary),
                        modifier = Modifier.weight(1f)
                    ) {
                        if (isSubmitting) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.onPrimary
                            )
                            Spacer(Modifier.width(8.dp))
                        }
                        Text(if (isEditing) "Save Changes" else "Submit Review")
                    }
                }
            }
        }
    }
}

@Composable
private fun InteractiveStarRow(
    rating: Int,
    starSize: Int = 34,
    onRatingSelected: (Int) -> Unit
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        for (star in 1..5) {
            val selected = star <= rating
            Icon(
                imageVector = if (selected) Icons.Default.Star else Icons.Outlined.StarOutline,
                contentDescription = "$star stars",
                tint = if (selected) Color(0xFFF59E0B) else Color(0xFF9CA3AF),
                modifier = Modifier
                    .size(starSize.dp)
                    .clickable { onRatingSelected(star) }
            )
        }
        if (rating > 0) {
            Spacer(Modifier.width(6.dp))
            Text(
                text = when (rating) {
                    5 -> "Excellent"
                    4 -> "Good"
                    3 -> "Average"
                    2 -> "Below Average"
                    else -> "Poor"
                },
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = Color(0xFFD97706)
            )
        }
    }
}
