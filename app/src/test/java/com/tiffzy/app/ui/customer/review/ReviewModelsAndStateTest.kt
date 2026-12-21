package com.tiffzy.app.ui.customer.review

import com.tiffzy.app.data.model.OrderItemReviewEligibility
import com.tiffzy.app.data.model.RatingSummaryDto
import com.tiffzy.app.data.model.SubmitReviewRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReviewModelsAndStateTest {

    @Test
    fun `item eligibility distinguishes cancelled and reviewable items`() {
        val eligibleItem = OrderItemReviewEligibility(
            orderItemId = 1,
            menuItemId = 101,
            itemName = "Chicken Biryani",
            eligible = true
        )
        val cancelledItem = OrderItemReviewEligibility(
            orderItemId = 2,
            menuItemId = 102,
            itemName = "Paneer Tikka",
            eligible = false,
            ineligibleReason = "ITEM_CANCELLED"
        )

        assertTrue(eligibleItem.eligible)
        assertFalse(cancelledItem.eligible)
        assertEquals("ITEM_CANCELLED", cancelledItem.ineligibleReason)
    }

    @Test
    fun `rating summary with zero reviews has null averageRating`() {
        val emptySummary = RatingSummaryDto(
            menuItemId = 101,
            name = "Chicken Biryani",
            averageRating = null,
            totalReviews = 0
        )
        assertNull(emptySummary.averageRating)
        assertEquals(0, emptySummary.totalReviews)
    }

    @Test
    fun `submit review request keeps food rating separate from packaging and delivery ratings`() {
        val req = SubmitReviewRequest(
            orderId = 1001,
            orderItemId = 2001,
            menuItemId = 101,
            foodRating = 5,
            packagingRating = 4,
            deliveryRating = 5,
            title = "Great taste",
            description = "Hot and fresh"
        )
        assertEquals(5, req.foodRating)
        assertEquals(4, req.packagingRating)
        assertEquals(5, req.deliveryRating)
    }
}
