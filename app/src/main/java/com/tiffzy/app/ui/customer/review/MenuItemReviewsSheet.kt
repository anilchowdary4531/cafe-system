package com.tiffzy.app.ui.customer.review

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.tiffzy.app.data.model.MenuItem
import com.tiffzy.app.data.model.ReviewDto
import com.tiffzy.app.utils.ImageUtils
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MenuItemReviewsSheet(
    menuItem: MenuItem,
    onDismiss: () -> Unit,
    reviewViewModel: ReviewViewModel = viewModel()
) {
    val state by reviewViewModel.menuReviewsUiState.collectAsState()

    LaunchedEffect(menuItem.id) {
        reviewViewModel.loadMenuItemReviews(menuItem.id, sort = "recent", rating = null)
    }

    ModalBottomSheet(onDismissRequest = onDismiss) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 620.dp)
                .padding(horizontal = 16.dp)
        ) {
            Text(menuItem.name, fontWeight = FontWeight.Bold, fontSize = 18.sp)
            Text(
                text = "₹${menuItem.price.toInt()} • ${menuItem.category}",
                fontSize = 13.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(Modifier.height(12.dp))

            val summary = state.summary
            if (summary != null && summary.totalReviews > 0) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(100.dp)) {
                        Text(
                            text = String.format(Locale.getDefault(), "%.1f", summary.averageRating ?: 0.0),
                            fontSize = 32.sp,
                            fontWeight = FontWeight.ExtraBold
                        )
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.Star, contentDescription = null, tint = Color(0xFFF59E0B), modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("${summary.totalReviews} reviews", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        for (star in 5 downTo 1) {
                            val count = summary.distribution[star.toString()] ?: 0
                            val pct = ((summary.percentages[star.toString()] ?: 0.0) / 100.0).toFloat().coerceIn(0f, 1f)
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("$star★", fontSize = 11.sp, modifier = Modifier.width(24.dp))
                                LinearProgressIndicator(
                                    progress = { pct },
                                    modifier = Modifier
                                        .weight(1f)
                                        .height(6.dp)
                                        .clip(RoundedCornerShape(4.dp)),
                                    color = Color(0xFFF59E0B)
                                )
                                Spacer(Modifier.width(6.dp))
                                Text("$count", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(28.dp))
                            }
                        }
                    }
                }
            } else if (!state.isLoading) {
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "No ratings yet. Be the first verified customer to review this dish after delivery!",
                        modifier = Modifier.padding(14.dp),
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            Spacer(Modifier.height(10.dp))

            // Sort controls
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val sortOptions = listOf(
                    "recent" to "Most Recent",
                    "highest" to "Highest Rated",
                    "lowest" to "Lowest Rated"
                )
                items(sortOptions) { (key, label) ->
                    FilterChip(
                        selected = state.sort == key,
                        onClick = { reviewViewModel.loadMenuItemReviews(menuItem.id, sort = key, rating = state.selectedStar) },
                        label = { Text(label, fontSize = 12.sp) }
                    )
                }
            }

            Spacer(Modifier.height(8.dp))
            HorizontalDivider()

            if (state.isLoading) {
                Box(modifier = Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
            } else {
                LazyColumn(
                    contentPadding = PaddingValues(vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    items(state.reviews, key = { it.id }) { review ->
                        ReviewListItemCard(review)
                    }
                }
            }
        }
    }
}

@Composable
private fun ReviewListItemCard(review: ReviewDto) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        tonalElevation = 1.dp,
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(review.customerName ?: "Customer", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    if (review.isVerifiedPurchase) {
                        Spacer(Modifier.width(6.dp))
                        Icon(Icons.Default.Verified, contentDescription = "Verified Purchase", tint = Color(0xFF059669), modifier = Modifier.size(14.dp))
                        Spacer(Modifier.width(2.dp))
                        Text("Verified Purchase", fontSize = 11.sp, color = Color(0xFF059669), fontWeight = FontWeight.Medium)
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Star, contentDescription = null, tint = Color(0xFFF59E0B), modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(2.dp))
                    Text("${review.foodRating}.0", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                }
            }

            if (!review.title.isNullOrBlank()) {
                Spacer(Modifier.height(4.dp))
                Text(review.title, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            }
            if (!review.description.isNullOrBlank()) {
                Spacer(Modifier.height(4.dp))
                Text(review.description, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }

            if (review.images.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(review.images) { img ->
                        AsyncImage(
                            model = ImageUtils.resolveImageUrl(img.url),
                            contentDescription = "Customer food photo",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(68.dp)
                                .clip(RoundedCornerShape(8.dp))
                        )
                    }
                }
            }

            if (!review.ownerReply.isNullOrBlank()) {
                Spacer(Modifier.height(8.dp))
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(8.dp)) {
                        Text("Restaurant Response", fontWeight = FontWeight.Bold, fontSize = 11.sp)
                        Text(review.ownerReply, fontSize = 12.sp)
                    }
                }
            }
        }
    }
}
